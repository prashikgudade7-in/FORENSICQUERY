-- FORENSICQUERY core schema.
-- Apply to a dedicated Supabase project. Do not reuse an unrelated application database.

create extension if not exists pgcrypto;

create table if not exists public.investigations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  category text not null default 'Digital forensics',
  status text not null default 'Active' check (status in ('Active','In review','Evidence pending','Closed')),
  description text not null default '' check (char_length(description) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table if not exists public.evidence_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  investigation_id uuid references public.investigations(id) on delete set null,
  name text not null check (char_length(name) between 1 and 160),
  evidence_type text not null default 'Other',
  source text not null default '' check (char_length(source) <= 500),
  description text not null default '' check (char_length(description) <= 2000),
  sha256 text check (sha256 is null or sha256 ~ '^[a-fA-F0-9]{64}$'),
  file_name text,
  file_size bigint check (file_size is null or file_size >= 0),
  mime_type text,
  integrity_label text not null default 'Unverified' check (integrity_label in ('Unverified','Pending review','Verified')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint evidence_investigation_owner_fk foreign key (investigation_id, owner_id)
    references public.investigations(id, owner_id) on delete restrict
);

create unique index if not exists investigations_id_owner_unique on public.investigations(id, owner_id);
create index if not exists investigations_owner_updated_idx on public.investigations(owner_id, updated_at desc);
create index if not exists evidence_owner_created_idx on public.evidence_records(owner_id, created_at desc);
create index if not exists evidence_investigation_idx on public.evidence_records(investigation_id);

create table if not exists public.evidence_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  evidence_id uuid not null references public.evidence_records(id) on delete cascade,
  event_type text not null check (event_type in ('registered','viewed','exported','hash_checked','transferred','note_added')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists evidence_events_owner_created_idx on public.evidence_events(owner_id, created_at desc);
create index if not exists evidence_events_evidence_created_idx on public.evidence_events(evidence_id, created_at desc);

alter table public.investigations enable row level security;
alter table public.evidence_records enable row level security;
alter table public.evidence_events enable row level security;

create policy "Owners can read investigations" on public.investigations
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can create investigations" on public.investigations
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Owners can update investigations" on public.investigations
  for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Owners can delete investigations" on public.investigations
  for delete to authenticated using ((select auth.uid()) = owner_id);

create policy "Owners can read evidence" on public.evidence_records
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can create evidence" on public.evidence_records
  for insert to authenticated with check (
    (select auth.uid()) = owner_id and
    (investigation_id is null or exists (
      select 1 from public.investigations i
      where i.id = investigation_id and i.owner_id = (select auth.uid())
    ))
  );
create policy "Owners can update evidence" on public.evidence_records
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id and
    (investigation_id is null or exists (
      select 1 from public.investigations i
      where i.id = investigation_id and i.owner_id = (select auth.uid())
    ))
  );
create policy "Owners can delete evidence" on public.evidence_records
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Audit events are append-only for authenticated users: no UPDATE or DELETE policies.
create policy "Owners can read evidence events" on public.evidence_events
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can append evidence events" on public.evidence_events
  for insert to authenticated with check (
    (select auth.uid()) = owner_id and exists (
      select 1 from public.evidence_records e
      where e.id = evidence_id and e.owner_id = (select auth.uid())
    )
  );

grant select, insert, update, delete on public.investigations to authenticated;
grant select, insert, update, delete on public.evidence_records to authenticated;
grant select, insert on public.evidence_events to authenticated;

-- This audit table is append-only through the exposed API, but project owners and
-- database administrators can still alter it. It is not a tamper-proof legal chain of custody.
