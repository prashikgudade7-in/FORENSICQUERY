-- Document processing and owner-scoped full-text evidence retrieval.
alter table public.evidence_records
  add column if not exists extracted_text text,
  add column if not exists processing_status text not null default 'not_processed',
  add column if not exists processed_at timestamptz,
  add column if not exists processing_error text;

alter table public.evidence_records
  drop constraint if exists evidence_records_processing_status_check;
alter table public.evidence_records
  add constraint evidence_records_processing_status_check
  check (processing_status in ('not_processed','processing','processed','unsupported','failed'));

alter table public.evidence_records
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(source, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(extracted_text, '')), 'C')
  ) stored;

create index if not exists evidence_search_vector_idx
  on public.evidence_records using gin (search_vector);

create or replace function public.search_evidence(
  p_query text,
  p_limit integer default 20
)
returns table (
  evidence_id uuid,
  evidence_name text,
  file_name text,
  evidence_type text,
  sha256 text,
  snippet text,
  relevance real
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with query_data as (
    select websearch_to_tsquery('english', left(trim(coalesce(p_query, '')), 300)) as query
  )
  select
    e.id,
    e.name,
    e.file_name,
    e.evidence_type,
    e.sha256,
    ts_headline(
      'english',
      left(coalesce(e.extracted_text, e.description, e.source, e.name), 20000),
      q.query,
      'StartSel=[[, StopSel=]], MaxFragments=2, MinWords=8, MaxWords=35'
    ),
    ts_rank_cd(e.search_vector, q.query)::real
  from public.evidence_records e
  cross join query_data q
  where auth.uid() is not null
    and length(trim(coalesce(p_query, ''))) between 2 and 300
    and e.owner_id = auth.uid()
    and e.archived_at is null
    and e.search_vector @@ q.query
  order by ts_rank_cd(e.search_vector, q.query) desc, e.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.search_evidence(text, integer) from public;
grant execute on function public.search_evidence(text, integer) to authenticated;
