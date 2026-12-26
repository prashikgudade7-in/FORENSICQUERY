-- Register evidence and its audit event in one database transaction.
-- The function runs as the caller (SECURITY INVOKER), so RLS remains authoritative.

create or replace function public.register_evidence_with_event(
  p_investigation_id uuid,
  p_name text,
  p_evidence_type text default 'Other',
  p_source text default '',
  p_description text default '',
  p_sha256 text default null,
  p_file_name text default null,
  p_file_size bigint default null,
  p_mime_type text default null
)
returns setof public.evidence_records
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  created_record public.evidence_records;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_name is null or length(btrim(p_name)) = 0 or length(p_name) > 160 then
    raise exception 'Evidence name is invalid' using errcode = '22023';
  end if;

  if p_sha256 is not null and p_sha256 !~* '^[a-f0-9]{64}$' then
    raise exception 'SHA-256 digest is invalid' using errcode = '22023';
  end if;

  if p_file_size is not null and (p_file_size < 0 or p_file_size > 262144000) then
    raise exception 'File size is outside the allowed range' using errcode = '22023';
  end if;

  insert into public.evidence_records (
    owner_id, investigation_id, name, evidence_type, source, description,
    sha256, file_name, file_size, mime_type, integrity_label
  ) values (
    auth.uid(), p_investigation_id, btrim(p_name), coalesce(nullif(p_evidence_type, ''), 'Other'),
    left(coalesce(p_source, ''), 500), left(coalesce(p_description, ''), 2000),
    p_sha256, left(p_file_name, 255), p_file_size, left(p_mime_type, 120), 'Unverified'
  )
  returning * into created_record;

  insert into public.evidence_events (
    owner_id, evidence_id, actor_id, event_type, details
  ) values (
    auth.uid(), created_record.id, auth.uid(), 'registered',
    jsonb_build_object('note', 'Evidence metadata registered through FORENSICQUERY API.')
  );

  return next created_record;
end;
$$;

revoke all on function public.register_evidence_with_event(uuid, text, text, text, text, text, text, bigint, text) from public, anon;
grant execute on function public.register_evidence_with_event(uuid, text, text, text, text, text, text, bigint, text) to authenticated;
