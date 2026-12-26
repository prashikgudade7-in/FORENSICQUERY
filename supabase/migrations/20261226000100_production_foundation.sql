-- FORENSICQUERY production foundation
-- Dedicated project migration: owner-scoped case data, append-only audit events,
-- and private evidence storage. No service-role credentials are used by the client.

create extension if not exists pgcrypto;

create table if not exists public.investigations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  title text not null,
  category text not null default 'Digital forensics',
  status text not null default 'Active',
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.investigations
  add column if not exists owner_id uuid references auth.users(id) on delete restrict,
  add column if not exists category text not null default 'Digital forensics',
  add column if not exists title text,
  add column if not exists description text not null default '',
  add column if not exists status text not null default 'Active',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.evidence_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  investigation_id uuid references public.investigations(id) on delete set null,
  name text not null,
  evidence_type text not null default 'Other',
  source text not null default '',
  description text not null default '',
  sha256 text,
  file_name text,
  storage_path text unique,
  file_size bigint,
  mime_type text,
  integrity_label text not null default 'Unverified',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.evidence_records
  add column if not exists owner_id uuid references auth.users(id) on delete restrict,
  add column if not exists investigation_id uuid references public.investigations(id) on delete set null,
  add column if not exists name text,
  add column if not exists evidence_type text not null default 'Other',
  add column if not exists source text not null default '',
  add column if not exists description text not null default '',
  add column if not exists sha256 text,
  add column if not exists file_name text,
  add column if not exists storage_path text,
  add column if not exists file_size bigint,
  add column if not exists mime_type text,
  add column if not exists integrity_label text not null default 'Unverified',
  add column if not exists archived_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists evidence_storage_path_unique_idx
  on public.evidence_records(storage_path) where storage_path is not null;

create table if not exists public.evidence_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  evidence_id uuid references public.evidence_records(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.evidence_events
  add column if not exists owner_id uuid references auth.users(id) on delete restrict,
  add column if not exists evidence_id uuid references public.evidence_records(id) on delete set null,
  add column if not exists actor_id uuid references auth.users(id) on delete set null,
  add column if not exists event_type text,
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists created_at timestamptz not null default now();

create index if not exists investigations_owner_updated_idx
  on public.investigations(owner_id, updated_at desc);
create index if not exists evidence_owner_created_idx
  on public.evidence_records(owner_id, created_at desc);
create index if not exists evidence_investigation_idx
  on public.evidence_records(investigation_id);
create index if not exists evidence_events_owner_created_idx
  on public.evidence_events(owner_id, created_at desc);
create index if not exists evidence_events_evidence_idx
  on public.evidence_events(evidence_id, created_at);

alter table public.investigations enable row level security;
alter table public.evidence_records enable row level security;
alter table public.evidence_events enable row level security;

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
  with check (owner_id = (select auth.uid()));
-- Evidence is archived, not hard-deleted, so its audit history remains available.
drop policy if exists "evidence_delete_own" on public.evidence_records;

drop policy if exists "evidence_events_select_own" on public.evidence_events;
create policy "evidence_events_select_own" on public.evidence_events
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "evidence_events_insert_own" on public.evidence_events;
create policy "evidence_events_insert_own" on public.evidence_events
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and actor_id = (select auth.uid())
    and (evidence_id is null or exists (
      select 1 from public.evidence_records e
      where e.id = evidence_id and e.owner_id = (select auth.uid())
    ))
  );

grant select, insert, update, delete on public.investigations to authenticated;
grant select, insert, update on public.evidence_records to authenticated;
grant select, insert on public.evidence_events to authenticated;
revoke update, delete on public.evidence_events from anon, authenticated;
revoke delete on public.evidence_records from anon, authenticated;

-- Private bucket: every object must be stored under <auth.uid()>/<case-id>/<evidence-id>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('forensic-evidence', 'forensic-evidence', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "forensic_evidence_read_own" on storage.objects;
create policy "forensic_evidence_read_own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'forensic-evidence'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "forensic_evidence_upload_own" on storage.objects;
create policy "forensic_evidence_upload_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'forensic-evidence'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

-- No client-side object update/delete policies: uploaded evidence is immutable.
