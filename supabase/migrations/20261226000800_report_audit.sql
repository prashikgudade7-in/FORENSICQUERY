-- Add report generation to the append-only investigation audit vocabulary.
alter table public.investigation_events
  drop constraint if exists investigation_events_event_type_check;

alter table public.investigation_events
  add constraint investigation_events_event_type_check
  check (event_type in ('created','updated','deleted','report_generated'));
