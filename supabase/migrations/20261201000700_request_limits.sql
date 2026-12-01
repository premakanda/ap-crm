begin;
-- Operational counters only. Never store IPs, chat IDs, JWTs or request payloads.
create table public.request_rate_limits (
  key_hash text primary key check (key_hash ~ '^[a-f0-9]{64}$'),
  window_start timestamptz not null,
  hits integer not null check (hits between 1 and 1001)
);
alter table public.request_rate_limits enable row level security;
alter table public.request_rate_limits force row level security;
revoke all on public.request_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.request_rate_limits to service_role;

create function public.consume_request_limit(p_key_hash text, p_limit integer)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare
  current_window timestamptz := pg_catalog.date_trunc('minute', pg_catalog.clock_timestamp());
  current_hits integer;
begin
  if p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$' or p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Invalid rate limit parameters' using errcode = '22023';
  end if;
  insert into public.request_rate_limits as limits (key_hash,window_start,hits)
    values (p_key_hash,current_window,1)
  on conflict (key_hash) do update set
    window_start = greatest(limits.window_start,excluded.window_start),
    hits = case when limits.window_start < excluded.window_start then 1 else least(limits.hits + 1,1001) end
  returning hits into current_hits;
  return current_hits <= p_limit;
end;
$$;
revoke all on function public.consume_request_limit(text,integer) from public,anon,authenticated;
grant execute on function public.consume_request_limit(text,integer) to service_role;
notify pgrst,'reload schema';
commit;
