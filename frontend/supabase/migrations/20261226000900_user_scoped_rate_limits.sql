-- Replace the publicly callable, caller-keyed limiter with authenticated user-scoped limits.
drop function if exists public.consume_auth_rate_limit(text, integer, integer);
drop table if exists public.auth_rate_limits;

create table if not exists public.user_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0),
  primary key (user_id, action)
);

alter table public.user_rate_limits enable row level security;
revoke all on public.user_rate_limits from anon, authenticated;

create or replace function public.consume_user_rate_limit(p_action text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit integer;
  v_window integer;
  v_attempts integer;
  v_started timestamptz;
begin
  if v_user_id is null then
    raise exception 'authenticated user required' using errcode = '42501';
  end if;

  case p_action
    when 'api' then v_limit := 120; v_window := 60;
    when 'mfa' then v_limit := 8; v_window := 900;
    when 'upload' then v_limit := 10; v_window := 3600;
    when 'ai' then v_limit := 5; v_window := 60;
    when 'process' then v_limit := 20; v_window := 3600;
    when 'download' then v_limit := 30; v_window := 3600;
    when 'search' then v_limit := 60; v_window := 60;
    when 'report' then v_limit := 5; v_window := 60;
    else raise exception 'unsupported rate-limit action' using errcode = '22023';
  end case;

  insert into public.user_rate_limits (user_id, action, window_started_at, attempts)
  values (v_user_id, p_action, now(), 1)
  on conflict (user_id, action) do update
    set window_started_at = case
          when public.user_rate_limits.window_started_at + make_interval(secs => v_window) <= now()
          then now()
          else public.user_rate_limits.window_started_at
        end,
        attempts = case
          when public.user_rate_limits.window_started_at + make_interval(secs => v_window) <= now()
          then 1
          else public.user_rate_limits.attempts + 1
        end
  returning attempts, window_started_at into v_attempts, v_started;

  return v_attempts <= v_limit;
end;
$$;

revoke all on function public.consume_user_rate_limit(text) from public;
revoke all on function public.consume_user_rate_limit(text) from anon;
grant execute on function public.consume_user_rate_limit(text) to authenticated;
