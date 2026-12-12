-- The caller uses the returned revision and verdict within the attempt transaction.
create function private.event_presence(p_festival uuid, p_lat float8, p_lon float8,
  p_accuracy float8, p_observed timestamptz)
returns table (outcome text, boundary_id uuid, revision timestamptz)
language plpgsql set search_path = '' as $$
declare
  boundary public.festival_zones;
begin
  if (p_lat between -90 and 90 and p_lon between -180 and 180
    and p_accuracy > 0 and p_accuracy <= 50
    and p_observed between clock_timestamp() - interval '60 seconds'
                       and clock_timestamp() + interval '10 seconds') is not true then
    return query select 'LOCATION_INVALID', null::uuid, null::timestamptz;
    return;
  end if;
  select * into boundary from public.festival_zones
    where festival_id = p_festival and kind = 'FESTIVAL_BOUNDARY' and archived_at is null for share;
  if not found then
    return query select 'LOCATION_UNAVAILABLE', null::uuid, null::timestamptz;
    return;
  end if;
  return query select case when extensions.st_covers(boundary.geom,
    extensions.st_setsrid(extensions.st_makepoint(p_lon,p_lat),4326))
    then 'INSIDE' else 'OUTSIDE_ZONE' end, boundary.id, boundary.updated_at;
end;
$$;
revoke all on function private.event_presence(uuid,float8,float8,float8,timestamptz) from public, anon, authenticated;

alter table public.challenge_submissions
  add column location_checked_at timestamptz,
  add column boundary_id uuid,
  add column boundary_revision timestamptz,
  add column matched_zone_ids uuid[] not null default '{}';

-- Prevent legacy clients from bypassing the gate.
drop function public.create_challenge_submission(uuid,uuid,uuid,text,text,text,bigint,text,boolean,boolean,interval);
create or replace function public.create_challenge_submission(
  p_submission_id uuid,
  p_challenge_id uuid,
  p_user_id uuid,
  p_idempotency_key text,
  p_storage_key text,
  p_content_type text,
  p_size_bytes bigint,
  p_terms_version text,
  p_age_confirmed boolean,
  p_sponsor_consent boolean,
  p_upload_ttl interval, p_lat float8, p_lon float8, p_accuracy float8, p_observed timestamptz
)
returns table (submission_id uuid, created boolean, outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c record;
  presence record;
  hits uuid[];
  rule jsonb;
  deadline timestamptz;
  v_existing uuid;
  v_attempts integer;
  v_rewarded integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_challenge_id::text || ':' || p_user_id::text, 0));

  select id into v_existing from public.challenge_submissions
    where challenge_id = p_challenge_id and user_id = p_user_id and idempotency_key = p_idempotency_key;
  if v_existing is not null then
    return query select v_existing, false, 'EXISTING'; return;
  end if;

  select c.id, c.festival_id, c.brand_id, c.status, c.starts_at, c.ends_at, c.current_version_id,
         c.max_attempts_per_user, c.max_rewards_per_user, c.requires_age_confirmation
    into v_c from public.challenges c where c.id = p_challenge_id for share;
  if v_c.id is null then
    return query select null::uuid, false, 'CHALLENGE_NOT_FOUND'; return;
  end if;
  if v_c.status <> 'ACTIVE' or now() < v_c.starts_at or now() >= v_c.ends_at
     or not private.brand_active_in_festival(v_c.festival_id, v_c.brand_id)
     or not exists (select 1 from public.festivals f where f.id = v_c.festival_id and f.status in ('PUBLISHED', 'ACTIVE')) then
    return query select null::uuid, false, 'CHALLENGE_NOT_ACTIVE'; return;
  end if;
  if v_c.requires_age_confirmation and not p_age_confirmed then
    return query select null::uuid, false, 'ELIGIBILITY_DECLARATION_REQUIRED'; return;
  end if;
  select least(f.ends_at,v_c.ends_at,now()+p_upload_ttl,now()+interval '15 minutes')
    into deadline from public.festivals f where f.id = v_c.festival_id
      and now() >= f.starts_at and now() < f.ends_at for share;
  if deadline is null then
    return query select null::uuid,false,'CHALLENGE_NOT_ACTIVE'; return;
  end if;
  select * into presence from private.event_presence(v_c.festival_id,p_lat,p_lon,p_accuracy,p_observed);
  if presence.outcome is distinct from 'INSIDE' then
    return query select null::uuid,false,presence.outcome; return;
  end if;

  select coalesce(array_agg(z.id),'{}'::uuid[]) into hits
    from public.challenge_version_zones link join public.festival_zones z on z.id=link.zone_id
    where link.version_id=v_c.current_version_id and z.festival_id=v_c.festival_id and z.archived_at is null
      and extensions.st_covers(z.geom,extensions.st_setsrid(extensions.st_makepoint(p_lon,p_lat),4326));
  for rule in select jsonb_array_elements(v.rules) from public.challenge_versions v where v.id=v_c.current_version_id loop
    if rule->>'type' = 'required_zone' and coalesce((rule->>'required')::boolean,true)
      and not exists (select 1 from jsonb_array_elements_text(rule->'zoneIds') item where item::uuid = any(hits)) then
      return query select null::uuid,false,'OUTSIDE_ZONE'; return;
    end if;
  end loop;

  select count(*) into v_attempts from public.challenge_submissions
    where challenge_id = p_challenge_id and user_id = p_user_id and processing_status <> 'UPLOAD_MISSING';
  if v_attempts >= v_c.max_attempts_per_user then
    return query select null::uuid, false, 'PARTICIPATION_LIMIT_REACHED'; return;
  end if;
  select count(*) into v_rewarded from public.challenge_submissions
    where challenge_id = p_challenge_id and user_id = p_user_id and reward_status = 'ALLOCATED';
  if v_rewarded >= v_c.max_rewards_per_user then
    return query select null::uuid, false, 'REWARD_ALREADY_RECEIVED'; return;
  end if;

  insert into public.challenge_submissions (
    id, festival_id, brand_id, challenge_id, challenge_version_id, user_id, idempotency_key, storage_key,
    declared_content_type, declared_size_bytes, terms_version, age_confirmed, sponsor_photo_access_consent,
    upload_expires_at, location_checked_at, boundary_id, boundary_revision, matched_zone_ids)
  values (
    p_submission_id, v_c.festival_id, v_c.brand_id, p_challenge_id, v_c.current_version_id, p_user_id, p_idempotency_key,
    p_storage_key, p_content_type, p_size_bytes, p_terms_version, p_age_confirmed, p_sponsor_consent, deadline, now(), presence.boundary_id, presence.revision, hits);
  return query select p_submission_id, true, 'CREATED';
end;
$$;
revoke all on function public.create_challenge_submission(uuid, uuid, uuid, text, text, text, bigint, text, boolean, boolean, interval,float8,float8,float8,timestamptz)
  from public, anon, authenticated;
grant execute on function public.create_challenge_submission(uuid, uuid, uuid, text, text, text, bigint, text, boolean, boolean, interval,float8,float8,float8,timestamptz)
  to service_role;

create function private.require_event_boundary() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('SCHEDULED','ACTIVE') and not exists (
    select 1 from public.festival_zones z where z.festival_id = new.festival_id
      and z.kind='FESTIVAL_BOUNDARY' and z.archived_at is null
  ) then
    raise exception 'Missing event perimeter' using errcode='22023', hint='CHALLENGE_NOT_READY';
  end if;
  new.gps_policy := 'REQUIRED';
  return new;
end;
$$;
create trigger require_event_boundary before insert or update of status,gps_policy on public.challenges
for each row execute function private.require_event_boundary();

update public.challenge_templates set
  supported_rule_types=array_remove(supported_rule_types,'festival_context'),
  default_rules=(select jsonb_agg(item) from jsonb_array_elements(default_rules) item where item->>'type'<>'festival_context')
where 'festival_context'=any(supported_rule_types);

-- Existing allocations stay redeemable. Never issue new rewards without presence evidence.
create or replace function public.allocate_reward(p_submission_id uuid, p_allocation_id uuid, p_code_hash text)
returns table (outcome text, allocation_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s record;
  v_c record;
  v_r record;
  v_existing uuid;
  v_user_count integer;
  v_winners integer;
begin
  select * into v_s from public.challenge_submissions where id = p_submission_id for update;
  if v_s.id is null then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;

  select id into v_existing from public.reward_allocations where submission_id = p_submission_id;
  if v_existing is not null then
    return query select 'ALLOCATED'::text, v_existing; return;
  end if;
  if v_s.reward_status not in ('NOT_EVALUATED') then
    return query select v_s.reward_status::text, null::uuid; return;
  end if;
  if v_s.location_checked_at is null or v_s.validation_status <> 'APPROVED' or v_s.moderation_status <> 'PASSED' then
    update public.challenge_submissions set reward_status = 'NOT_ELIGIBLE' where id = p_submission_id;
    return query select 'NOT_ELIGIBLE'::text, null::uuid; return;
  end if;

  select max_winners, max_rewards_per_user into v_c from public.challenges where id = v_s.challenge_id;
  select * into v_r from public.rewards where challenge_id = v_s.challenge_id and status = 'ACTIVE' for update;
  if v_r.id is null then
    update public.challenge_submissions set reward_status = 'NO_REWARD' where id = p_submission_id;
    return query select 'NO_REWARD'::text, null::uuid; return;
  end if;

  select count(*) into v_user_count from public.reward_allocations
    where challenge_id = v_s.challenge_id and user_id = v_s.user_id and status <> 'REVOKED';
  if v_user_count >= v_c.max_rewards_per_user then
    update public.challenge_submissions set reward_status = 'LIMIT_REACHED' where id = p_submission_id;
    insert into public.reward_events (reward_id, festival_id, brand_id, event_type, details)
      values (v_r.id, v_s.festival_id, v_s.brand_id, 'LIMIT_REACHED', jsonb_build_object('submission_id', p_submission_id));
    return query select 'LIMIT_REACHED'::text, null::uuid; return;
  end if;

  if v_c.max_winners is not null then
    select count(distinct user_id) into v_winners from public.reward_allocations
      where challenge_id = v_s.challenge_id and status <> 'REVOKED';
    if v_winners >= v_c.max_winners then
      update public.challenge_submissions set reward_status = 'OUT_OF_STOCK' where id = p_submission_id;
      insert into public.reward_events (reward_id, festival_id, brand_id, event_type, details)
        values (v_r.id, v_s.festival_id, v_s.brand_id, 'OUT_OF_STOCK', jsonb_build_object('reason', 'MAX_WINNERS'));
      return query select 'OUT_OF_STOCK'::text, null::uuid; return;
    end if;
  end if;

  -- Conditional decrement: never negative, never over-allocated (row is locked above).
  update public.rewards set allocated_count = allocated_count + 1
    where id = v_r.id and allocated_count < total_quantity;
  if not found then
    update public.challenge_submissions set reward_status = 'OUT_OF_STOCK' where id = p_submission_id;
    insert into public.reward_events (reward_id, festival_id, brand_id, event_type, details)
      values (v_r.id, v_s.festival_id, v_s.brand_id, 'OUT_OF_STOCK', jsonb_build_object('reason', 'NO_STOCK'));
    return query select 'OUT_OF_STOCK'::text, null::uuid; return;
  end if;

  insert into public.reward_allocations (id, reward_id, festival_id, brand_id, challenge_id, submission_id, user_id,
                                         code_hash, expires_at)
  values (p_allocation_id, v_r.id, v_s.festival_id, v_s.brand_id, v_s.challenge_id, p_submission_id, v_s.user_id,
          p_code_hash,
          least(v_r.redemption_expires_at,
                case when v_r.allocation_ttl_hours is null then null
                     else now() + make_interval(hours => v_r.allocation_ttl_hours) end));
  update public.challenge_submissions set reward_status = 'ALLOCATED' where id = p_submission_id;
  insert into public.reward_events (reward_id, allocation_id, festival_id, brand_id, event_type)
    values (v_r.id, p_allocation_id, v_s.festival_id, v_s.brand_id, 'ALLOCATED');
  perform private.write_audit('system', null, v_s.festival_id, 'reward.allocated', 'reward_allocation',
    p_allocation_id::text, null, jsonb_build_object('reward_id', v_r.id, 'brand_id', v_s.brand_id));
  return query select 'ALLOCATED'::text, p_allocation_id;
end;
$$;
