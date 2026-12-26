-- Extend audit vocabulary as backend workflows become available.
alter table public.evidence_events
  drop constraint if exists evidence_events_event_type_check;

alter table public.evidence_events
  add constraint evidence_events_event_type_check
  check (event_type in (
    'registered','viewed','exported','hash_checked','transferred',
    'note_added','archived','metadata_updated','processed',
    'ocr_completed','ocr_no_text','integrity_check_passed','integrity_check_failed'
  ));


-- Preserve the UI's explicit mismatch state after a fresh byte-for-byte check.
alter table public.evidence_records
  drop constraint if exists evidence_records_integrity_label_check;
alter table public.evidence_records
  add constraint evidence_records_integrity_label_check
  check (integrity_label in ('Unverified','Pending review','Verified','Mismatch'));
