-- Extend audit vocabulary as backend workflows become available.
alter table public.evidence_events
  drop constraint if exists evidence_events_event_type_check;

alter table public.evidence_events
  add constraint evidence_events_event_type_check
  check (event_type in (
    'registered','viewed','exported','hash_checked','transferred',
    'note_added','archived','metadata_updated','processed'
  ));
