-- OCR output is stored separately so the original best-effort extraction is preserved.
ALTER TABLE public.evidence_records
  ADD COLUMN IF NOT EXISTS ocr_text text,
  ADD COLUMN IF NOT EXISTS ocr_status text,
  ADD COLUMN IF NOT EXISTS extraction_method text,
  ADD COLUMN IF NOT EXISTS extraction_completed_at timestamptz;

ALTER TABLE public.evidence_records
  DROP CONSTRAINT IF EXISTS evidence_records_ocr_text_length_check;
ALTER TABLE public.evidence_records
  ADD CONSTRAINT evidence_records_ocr_text_length_check
  CHECK (ocr_text IS NULL OR char_length(ocr_text) <= 200000);

-- Include OCR output in the same owner-scoped full-text index as native extraction.
DROP INDEX IF EXISTS public.evidence_search_vector_idx;
ALTER TABLE public.evidence_records DROP COLUMN IF EXISTS search_vector;
ALTER TABLE public.evidence_records
  ADD COLUMN search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(source, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(extracted_text, '')), 'C') ||
    setweight(to_tsvector('english', coalesce(ocr_text, '')), 'C')
  ) STORED;
CREATE INDEX evidence_search_vector_idx
  ON public.evidence_records USING gin (search_vector);

ALTER TABLE public.evidence_events
  ADD COLUMN IF NOT EXISTS chain_sequence bigint,
  ADD COLUMN IF NOT EXISTS previous_event_hash text,
  ADD COLUMN IF NOT EXISTS event_hash text;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.set_evidence_event_chain()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  previous_sequence bigint;
  previous_hash text;
  canonical text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.owner_id::text, 0));
  SELECT chain_sequence, event_hash
    INTO previous_sequence, previous_hash
    FROM public.evidence_events
    WHERE owner_id = NEW.owner_id AND chain_sequence IS NOT NULL
    ORDER BY chain_sequence DESC
    LIMIT 1;
  NEW.chain_sequence := COALESCE(previous_sequence, 0) + 1;
  NEW.previous_event_hash := previous_hash;
  canonical := jsonb_build_object(
    'sequence', NEW.chain_sequence,
    'previous_hash', NEW.previous_event_hash,
    'owner_id', NEW.owner_id,
    'actor_id', NEW.actor_id,
    'evidence_id', NEW.evidence_id,
    'event_type', NEW.event_type,
    'details', NEW.details,
    'created_at', NEW.created_at
  )::text;
  NEW.event_hash := encode(extensions.digest(convert_to(canonical, 'UTF8'), 'sha256'), 'hex');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS evidence_events_chain_before_insert ON public.evidence_events;
CREATE TRIGGER evidence_events_chain_before_insert
BEFORE INSERT ON public.evidence_events
FOR EACH ROW EXECUTE FUNCTION public.set_evidence_event_chain();

CREATE OR REPLACE FUNCTION public.prevent_evidence_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Evidence custody events are append-only.';
END;
$$;

DROP TRIGGER IF EXISTS evidence_events_immutable ON public.evidence_events;
CREATE TRIGGER evidence_events_immutable
BEFORE UPDATE OR DELETE ON public.evidence_events
FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_event_mutation();

COMMENT ON COLUMN public.evidence_events.event_hash IS
  'SHA-256 hash link for append-only application custody events. A privileged database administrator can still alter database state; this is not an external trusted timestamp or forensic certification.';

CREATE OR REPLACE FUNCTION public.verify_evidence_event_chain()
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  chain_valid boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  WITH ordered AS (
    SELECT
      owner_id,
      chain_sequence,
      previous_event_hash,
      event_hash,
      lag(event_hash) OVER (PARTITION BY owner_id ORDER BY chain_sequence) AS prior_hash,
      row_number() OVER (PARTITION BY owner_id ORDER BY chain_sequence) AS expected_sequence,
      jsonb_build_object(
        'sequence', chain_sequence,
        'previous_hash', previous_event_hash,
        'owner_id', owner_id,
        'actor_id', actor_id,
        'evidence_id', evidence_id,
        'event_type', event_type,
        'details', details,
        'created_at', created_at
      )::text AS canonical
    FROM public.evidence_events
    WHERE owner_id = auth.uid() AND chain_sequence IS NOT NULL
  )
  SELECT COALESCE(bool_and(
    chain_sequence = expected_sequence
    AND previous_event_hash IS NOT DISTINCT FROM prior_hash
    AND event_hash = encode(extensions.digest(convert_to(canonical, 'UTF8'), 'sha256'), 'hex')
  ), false)
  INTO chain_valid
  FROM ordered;
  RETURN chain_valid;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_evidence_event_chain() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_evidence_event_chain() TO authenticated;

-- Require a verified second factor for every authenticated write path.
-- Existing owner policies remain permissive; these restrictive policies add an AAL2 condition.
DROP POLICY IF EXISTS investigations_insert_require_aal2 ON public.investigations;
CREATE POLICY investigations_insert_require_aal2 ON public.investigations
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

DROP POLICY IF EXISTS investigations_update_require_aal2 ON public.investigations;
CREATE POLICY investigations_update_require_aal2 ON public.investigations
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

DROP POLICY IF EXISTS investigations_delete_require_aal2 ON public.investigations;
CREATE POLICY investigations_delete_require_aal2 ON public.investigations
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2');

DROP POLICY IF EXISTS evidence_insert_require_aal2 ON public.evidence_records;
CREATE POLICY evidence_insert_require_aal2 ON public.evidence_records
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

DROP POLICY IF EXISTS evidence_update_require_aal2 ON public.evidence_records;
CREATE POLICY evidence_update_require_aal2 ON public.evidence_records
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((auth.jwt() ->> 'aal') = 'aal2')
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

DROP POLICY IF EXISTS evidence_events_insert_require_aal2 ON public.evidence_events;
CREATE POLICY evidence_events_insert_require_aal2 ON public.evidence_events
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((auth.jwt() ->> 'aal') = 'aal2');

CREATE OR REPLACE FUNCTION public.prevent_evidence_file_metadata_replacement()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.storage_path IS NOT NULL AND (
    NEW.storage_path IS DISTINCT FROM OLD.storage_path
    OR NEW.file_name IS DISTINCT FROM OLD.file_name
  ) THEN
    RAISE EXCEPTION 'Stored evidence object path and filename are immutable.';
  END IF;

  -- The server may finalize a pending upload exactly once with its measured
  -- byte size, MIME type and SHA-256 digest. After verification, those fields
  -- cannot be changed through the application role.
  IF OLD.storage_path IS NOT NULL
     AND OLD.upload_status = 'verified'
     AND (
       NEW.sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.file_size IS DISTINCT FROM OLD.file_size
       OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
     ) THEN
    RAISE EXCEPTION 'Verified evidence file metadata is immutable. Register a new evidence record for a replacement.';
  END IF;

  IF OLD.storage_path IS NOT NULL
     AND OLD.upload_status = 'upload_pending'
     AND (
       NEW.sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.file_size IS DISTINCT FROM OLD.file_size
       OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
     )
     AND NOT (NEW.upload_status = 'verified' AND NEW.file_verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Pending upload metadata can only be finalized by server verification.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS evidence_file_metadata_immutable ON public.evidence_records;
CREATE TRIGGER evidence_file_metadata_immutable
BEFORE UPDATE ON public.evidence_records
FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_file_metadata_replacement();
