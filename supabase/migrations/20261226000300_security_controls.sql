-- Security controls: durable rate limits, ownership checks and private object policy.
create table if not exists public.auth_rate_limits (
  rate_key text primary key check (rate_key ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0)
);
alter table public.auth_rate_limits enable row level security;
revoke all on public.auth_rate_limits from anon, authenticated;

create or replace function public.consume_auth_rate_limit(
  p_rate_key text,
  p_limit integer default 8,
  p_window_seconds integer default 900
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_attempts integer;
begin
  if p_rate_key !~ '^[a-f0-9]{64}$'
     or p_limit < 1 or p_limit > 100
     or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate-limit parameters' using errcode = '22023';
  end if;

  insert into public.auth_rate_limits(rate_key, window_started_at, attempts)
  values (p_rate_key, now(), 1)
  on conflict (rate_key) do update
    set window_started_at = case
          when public.auth_rate_limits.window_started_at < now() - make_interval(secs => p_window_seconds)
          then now() else public.auth_rate_limits.window_started_at end,
        attempts = case
          when public.auth_rate_limits.window_started_at < now() - make_interval(secs => p_window_seconds)
          then 1 else public.auth_rate_limits.attempts + 1 end
  returning attempts into current_attempts;

  return current_attempts <= p_limit;
end;
$$;
revoke all on function public.consume_auth_rate_limit(text, integer, integer) from public;
grant execute on function public.consume_auth_rate_limit(text, integer, integer) to anon, authenticated;

-- Enforce owner scope even when an API caller supplies a different investigation ID.
alter table public.investigations enable row level security;
alter table public.evidence_records enable row level security;
alter table public.evidence_events enable row level security;

-- Keep API audit-event writes compatible with the core schema.
-- actor_id is explicit so the database can verify who performed each action.
alter table public.evidence_events
  add column if not exists actor_id uuid references auth.users(id) on delete cascade;

update public.evidence_events
set actor_id = owner_id
where actor_id is null;

alter table public.evidence_events
  alter column actor_id set not null;

create index if not exists evidence_events_actor_id_idx
  on public.evidence_events(actor_id);

alter table public.evidence_events
  drop constraint if exists evidence_events_event_type_check;

alter table public.evidence_events
  add constraint evidence_events_event_type_check
  check (event_type in (
    'registered','viewed','exported','hash_checked','transferred',
    'note_added','archived','metadata_updated'
  ));

drop policy if exists "investigations_select_own" on public.investigations;
create policy "investigations_select_own" on public.investigations
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "investigations_insert_own" on public.investigations;
create policy "investigations_insert_own" on public.investigations
  for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "investigations_update_own" on public.investigations;
create policy "investigations_update_own" on public.investigations
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
drop policy if exists "investigations_delete_own" on public.investigations;
create policy "investigations_delete_own" on public.investigations
  for delete to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "evidence_select_own" on public.evidence_records;
create policy "evidence_select_own" on public.evidence_records
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "evidence_insert_own" on public.evidence_records;
create policy "evidence_insert_own" on public.evidence_records
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and (investigation_id is null or exists (
      select 1 from public.investigations i
      where i.id = investigation_id and i.owner_id = (select auth.uid())
    ))
  );
drop policy if exists "evidence_update_own" on public.evidence_records;
create policy "evidence_update_own" on public.evidence_records
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and (investigation_id is null or exists (
      select 1 from public.investigations i
      where i.id = investigation_id and i.owner_id = (select auth.uid())
    ))
  );
drop policy if exists "evidence_events_select_own" on public.evidence_events;
create policy "evidence_events_select_own" on public.evidence_events
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "evidence_events_insert_own" on public.evidence_events;
create policy "evidence_events_insert_own" on public.evidence_events
  for insert to authenticated with check (
    owner_id = (select auth.uid()) and actor_id = (select auth.uid())
    and (evidence_id is null or exists (
      select 1 from public.evidence_records e
      where e.id = evidence_id and e.owner_id = (select auth.uid())
    ))
  );

revoke all on public.investigations, public.evidence_records, public.evidence_events from anon;
grant select, insert, update, delete on public.investigations to authenticated;
grant select, insert, update on public.evidence_records to authenticated;
grant select, insert on public.evidence_events to authenticated;
revoke update, delete on public.evidence_events from authenticated;
revoke delete on public.evidence_records from authenticated;

-- Uploads must be private, owner-scoped and linked to a pre-existing evidence record.
update storage.buckets
set public = false,
    file_size_limit = 52428800,
    allowed_mime_types = array[
      'application/pdf','application/json','application/zip','text/plain','text/csv','text/markdown','application/xml','text/html','text/tab-separated-values',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/jpeg','image/png','image/webp','audio/mpeg','audio/wav','video/mp4'
    ]
where id = 'forensic-evidence';

drop policy if exists "forensic_evidence_read_own" on storage.objects;
create policy "forensic_evidence_read_own" on storage.objects
for select to authenticated using (
  bucket_id = 'forensic-evidence'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and exists (
    select 1 from public.evidence_records e
    where e.id::text = (storage.foldername(name))[3]
      and e.owner_id = (select auth.uid())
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
  )
);


-- Require an AAL2 session for every protected record and stored object.
-- The app supplies an enrollment/challenge flow before rendering the workspace.
drop policy if exists "require_aal2_investigations" on public.investigations;
create policy "require_aal2_investigations" on public.investigations
  as restrictive for all to authenticated
  using ((select auth.jwt()->>'aal') = 'aal2')
  with check ((select auth.jwt()->>'aal') = 'aal2');

drop policy if exists "require_aal2_evidence" on public.evidence_records;
create policy "require_aal2_evidence" on public.evidence_records
  as restrictive for all to authenticated
  using ((select auth.jwt()->>'aal') = 'aal2')
  with check ((select auth.jwt()->>'aal') = 'aal2');

drop policy if exists "require_aal2_evidence_events" on public.evidence_events;
create policy "require_aal2_evidence_events" on public.evidence_events
  as restrictive for all to authenticated
  using ((select auth.jwt()->>'aal') = 'aal2')
  with check ((select auth.jwt()->>'aal') = 'aal2');

drop policy if exists "require_aal2_forensic_evidence" on storage.objects;
create policy "require_aal2_forensic_evidence" on storage.objects
  as restrictive for all to authenticated
  using ((select auth.jwt()->>'aal') = 'aal2')
  with check ((select auth.jwt()->>'aal') = 'aal2');
