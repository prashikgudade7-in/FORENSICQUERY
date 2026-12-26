ALTER TABLE public.evidence_records ADD COLUMN IF NOT EXISTS extracted_text text;
ALTER TABLE public.evidence_records DROP CONSTRAINT IF EXISTS evidence_records_extracted_text_length_check;
ALTER TABLE public.evidence_records ADD CONSTRAINT evidence_records_extracted_text_length_check CHECK (extracted_text IS NULL OR char_length(extracted_text) <= 200000);
