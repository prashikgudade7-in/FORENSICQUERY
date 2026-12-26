-- FORENSICQUERY: strengthen object-level authorization for evidence updates.
drop policy if exists "evidence_update_own" on public.evidence_records;
create policy "evidence_update_own" on public.evidence_records
for update to authenticated
using (owner_id = (select auth.uid()))
with check (
  owner_id = (select auth.uid())
  and (
    investigation_id is null
    or exists (
      select 1 from public.investigations i
      where i.id = investigation_id
        and i.owner_id = (select auth.uid())
    )
  )
);
drop policy if exists "evidence_insert_own" on public.evidence_records;
create policy "evidence_insert_own" on public.evidence_records
for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and (
    investigation_id is null
    or exists (
      select 1 from public.investigations i
      where i.id = investigation_id
        and i.owner_id = (select auth.uid())
    )
  )
);
