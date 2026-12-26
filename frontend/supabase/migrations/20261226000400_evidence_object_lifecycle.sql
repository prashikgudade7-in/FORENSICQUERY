-- Evidence object lifecycle: metadata is not trusted until bytes are verified.
alter table public.evidence_records
  add column if not exists storage_path text unique,
  add column if not exists upload_status text not null default 'metadata_only',
  add column if not exists file_verified_at timestamptz;

alter table public.evidence_records
  drop constraint if exists evidence_records_upload_status_check;
alter table public.evidence_records
  add constraint evidence_records_upload_status_check
  check (upload_status in ('metadata_only','upload_pending','verified','rejected'));

update storage.buckets
set public = false,
    file_size_limit = 6291456
where id = 'forensic-evidence';

-- The app uses a short-lived signed URL for one immutable, owner-scoped object path.
-- Keep all object reads behind the existing owner + investigation + AAL2 policies.

drop policy if exists "forensic_evidence_delete_own" on storage.objects;
create policy "forensic_evidence_delete_own" on storage.objects
for delete to authenticated using (
  bucket_id = 'forensic-evidence'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and exists (
    select 1 from public.evidence_records e
    where e.id::text = (storage.foldername(name))[3]
      and e.owner_id = (select auth.uid())
  )
);


-- Bind every Storage object to the exact path registered on its evidence row.
-- Reassignment does not change storage_path, so existing files remain accessible
-- to their owner without relying on the current investigation_id.
drop policy if exists "forensic_evidence_read_own" on storage.objects;
create policy "forensic_evidence_read_own" on storage.objects
for select to authenticated using (
  bucket_id = 'forensic-evidence'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and exists (
    select 1 from public.evidence_records e
    where e.id::text = (storage.foldername(name))[3]
      and e.owner_id = (select auth.uid())
      and e.storage_path = name
      and e.archived_at is null
      and e.upload_status in ('upload_pending','verified')
  )
);

drop policy if exists "forensic_evidence_upload_own" on storage.objects;
create policy "forensic_evidence_upload_own" on storage.objects
for insert to authenticated with check (
  bucket_id = 'forensic-evidence'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and exists (
    select 1 from public.evidence_records e
    where e.id::text = (storage.foldername(name))[3]
      and e.owner_id = (select auth.uid())
      and e.storage_path = name
      and e.archived_at is null
      and e.upload_status = 'upload_pending'
  )
);

drop policy if exists "forensic_evidence_delete_own" on storage.objects;
create policy "forensic_evidence_delete_own" on storage.objects
for delete to authenticated using (
  bucket_id = 'forensic-evidence'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and exists (
    select 1 from public.evidence_records e
    where e.id::text = (storage.foldername(name))[3]
      and e.owner_id = (select auth.uid())
      and e.storage_path = name
  )
);
