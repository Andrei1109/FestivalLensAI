create table private.ai_request_reservations (
  festival_id uuid not null references public.festivals(id) on delete cascade,
  challenge_id uuid references public.challenges(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.ai_request_reservations enable row level security;
revoke all on private.ai_request_reservations from public, anon, authenticated;
create index ai_reservations_festival_time on private.ai_request_reservations(festival_id, created_at);

insert into private.ai_request_reservations(festival_id, challenge_id, created_at)
select festival_id, challenge_id, created_at from public.ai_usage_logs
where festival_id is not null and operation = 'VISUAL_VALIDATION'
  and status <> 'BUDGET_EXCEEDED' and created_at > now() - interval '24 hours';

-- A reservation consumes one attempt, including failures, so concurrent calls
-- and retries cannot exceed the configured rolling request allowance.
create function public.reserve_vision_request(p_festival uuid, p_challenge uuid,
  p_festival_limit integer, p_challenge_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare festival_count bigint; challenge_count bigint;
begin
  if p_festival_limit < 1 or p_challenge_limit < 1 then raise exception 'invalid budget'; end if;
  if p_challenge is not null and not exists (
    select 1 from public.challenges where id = p_challenge and festival_id = p_festival
  ) then raise exception 'challenge outside festival'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vision:' || p_festival::text, 0));
  delete from private.ai_request_reservations where festival_id = p_festival and created_at <= now() - interval '24 hours';
  select count(*), count(*) filter (where challenge_id = p_challenge)
    into festival_count, challenge_count from private.ai_request_reservations where festival_id = p_festival;
  if festival_count >= p_festival_limit or (p_challenge is not null and challenge_count >= p_challenge_limit)
    then return false; end if;
  insert into private.ai_request_reservations(festival_id, challenge_id) values(p_festival, p_challenge);
  return true;
end;
$$;
revoke all on function public.reserve_vision_request(uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.reserve_vision_request(uuid,uuid,integer,integer) to service_role;
