create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create table if not exists private.api_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  route_key text not null,
  window_start bigint not null,
  request_count integer not null default 0,
  primary key (user_id, route_key)
);
alter table private.api_rate_limits enable row level security;
drop policy if exists api_rate_limits_select_own on private.api_rate_limits;
create policy api_rate_limits_select_own on private.api_rate_limits for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists api_rate_limits_insert_own on private.api_rate_limits;
create policy api_rate_limits_insert_own on private.api_rate_limits for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists api_rate_limits_update_own on private.api_rate_limits;
create policy api_rate_limits_update_own on private.api_rate_limits for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on private.api_rate_limits to authenticated;

create or replace function public.consume_api_rate_limit(p_route_key text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_window bigint := floor(extract(epoch from now()) / 60)::bigint;
  v_count integer;
  v_limit integer;
begin
  if v_user is null then return false; end if;
  v_limit := case p_route_key when 'investigations' then 60 when 'evidence' then 30 else 0 end;
  if v_limit = 0 then return false; end if;
  insert into private.api_rate_limits(user_id, route_key, window_start, request_count)
  values (v_user, p_route_key, v_window, 1)
  on conflict (user_id, route_key) do update
    set window_start = excluded.window_start,
        request_count = case when private.api_rate_limits.window_start = excluded.window_start
          then private.api_rate_limits.request_count + 1 else 1 end
  returning request_count into v_count;
  return v_count <= v_limit;
end;
$$;
revoke all on function public.consume_api_rate_limit(text) from public, anon;
grant execute on function public.consume_api_rate_limit(text) to authenticated;
