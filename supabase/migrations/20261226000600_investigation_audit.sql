-- Append-only audit trail for investigation lifecycle events.
create table if not exists public.investigation_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  investigation_id uuid references public.investigations(id) on delete set null,
  event_type text not null check (event_type in ('created','updated','deleted')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists investigation_events_owner_created_idx
  on public.investigation_events(owner_id, created_at desc);
create index if not exists investigation_events_investigation_idx
  on public.investigation_events(investigation_id, created_at desc);

alter table public.investigation_events enable row level security;
drop policy if exists "investigation_events_select_own" on public.investigation_events;
create policy "investigation_events_select_own" on public.investigation_events
  for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "investigation_events_insert_own" on public.investigation_events;
create policy "investigation_events_insert_own" on public.investigation_events
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and actor_id = (select auth.uid())
    and (investigation_id is null or exists (
      select 1 from public.investigations i
      where i.id = investigation_id and i.owner_id = (select auth.uid())
    ))
  );

drop policy if exists "require_aal2_investigation_events" on public.investigation_events;
create policy "require_aal2_investigation_events" on public.investigation_events
  as restrictive for all to authenticated
  using ((select auth.jwt()->>'aal') = 'aal2')
  with check ((select auth.jwt()->>'aal') = 'aal2');

revoke all on public.investigation_events from anon;
grant select, insert on public.investigation_events to authenticated;
revoke update, delete on public.investigation_events from authenticated;
