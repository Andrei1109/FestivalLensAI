-- SUB-01..11, REW-01..07, AI-08, STAT-08/09 — Challenge submissions, rewards with
-- transactional allocation/redemption, AI usage tracking, brand exports.
-- Also the shared invitation acceptance workflow (AUTH-05 + BRAND-07).
-- Owner: Developer 2 (accept_invitation is shared with Developer 1).

-- ---------------------------------------------------------------------------
-- Submissions (SUB-01): separate processing / validation / moderation / reward states.
-- ---------------------------------------------------------------------------
create type public.submission_validation_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'MANUAL_REVIEW');
create type public.submission_moderation_status as enum ('PENDING', 'PASSED', 'REJECTED', 'REVIEW');
create type public.submission_reward_status as enum
  ('NOT_EVALUATED', 'ALLOCATED', 'OUT_OF_STOCK', 'LIMIT_REACHED', 'NO_REWARD', 'NOT_ELIGIBLE');

create table public.challenge_submissions (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null,
  brand_id uuid not null,
  challenge_id uuid not null,
  challenge_version_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  storage_key text not null unique,
  declared_content_type text not null check (declared_content_type in ('image/jpeg', 'image/png', 'image/webp')),
  declared_size_bytes bigint not null check (declared_size_bytes > 0),
  content_hash text check (content_hash is null or char_length(content_hash) = 64),
  captured_at timestamptz,
  capture_time_kind text,
  gps extensions.geometry(Point, 4326),
  terms_version text not null check (char_length(terms_version) between 1 and 32),
  age_confirmed boolean not null default false,
  sponsor_photo_access_consent boolean not null default false,
  processing_status public.photo_processing_status not null default 'AWAITING_UPLOAD',
  processing_stage text,
  validation_status public.submission_validation_status not null default 'PENDING',
  moderation_status public.submission_moderation_status not null default 'PENDING',
  reward_status public.submission_reward_status not null default 'NOT_EVALUATED',
  reason_codes text[] not null default '{}',
  risk_flags text[] not null default '{}',
  upload_expires_at timestamptz not null,
  submitted_at timestamptz,
  validated_at timestamptz,
  sponsor_access_revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint challenge_submissions_scope_fk foreign key (festival_id, brand_id, challenge_id)
    references public.challenges (festival_id, brand_id, id),
  constraint challenge_submissions_version_fk foreign key (challenge_id, challenge_version_id)
    references public.challenge_versions (challenge_id, id),
  constraint challenge_submissions_idem_uq unique (challenge_id, user_id, idempotency_key)
);
create index challenge_submissions_challenge_idx on public.challenge_submissions (challenge_id, validation_status, created_at desc, id desc);
create index challenge_submissions_user_idx on public.challenge_submissions (user_id, created_at desc);
create index challenge_submissions_hash_idx on public.challenge_submissions (challenge_id, content_hash) where content_hash is not null;
create index challenge_submissions_processing_idx on public.challenge_submissions (processing_status, updated_at)
  where processing_status in ('QUEUED', 'PROCESSING');
create trigger challenge_submissions_set_updated_at before update on public.challenge_submissions
  for each row execute function private.set_updated_at();

create table public.challenge_submission_rule_results (
  submission_id uuid not null references public.challenge_submissions (id) on delete cascade,
  rule_id text not null check (char_length(rule_id) <= 64),
  rule_type text not null,
  category text not null check (category in ('DETERMINISTIC', 'GEO_TEMPORAL', 'VISUAL', 'MODERATION')),
  required boolean not null default true,
  result text not null check (result in ('PASS', 'FAIL', 'UNCERTAIN', 'SKIPPED')),
  confidence numeric(4, 3) check (confidence is null or confidence between 0 and 1),
  reason_code text,
  created_at timestamptz not null default now(),
  primary key (submission_id, rule_id)
);

create table public.challenge_submission_review_events (
  id bigint generated always as identity primary key,
  submission_id uuid not null references public.challenge_submissions (id) on delete cascade,
  festival_id uuid not null,
  challenge_version_id uuid not null,
  reviewer_user_id uuid references public.profiles (id) on delete set null,
  from_status public.submission_validation_status not null,
  to_status public.submission_validation_status not null,
  reason text check (reason is null or char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);
create trigger challenge_submission_review_events_append_only before update or delete on public.challenge_submission_review_events
  for each row execute function private.reject_audit_mutation();

-- Create a submission with attempt-limit enforcement under a per-(challenge,user) lock (SUB-02/04/10).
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
  p_upload_ttl interval
)
returns table (submission_id uuid, created boolean, outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c record;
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
    into v_c from public.challenges c where c.id = p_challenge_id;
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
    upload_expires_at)
  values (
    p_submission_id, v_c.festival_id, v_c.brand_id, p_challenge_id, v_c.current_version_id, p_user_id, p_idempotency_key,
    p_storage_key, p_content_type, p_size_bytes, p_terms_version, p_age_confirmed, p_sponsor_consent, now() + p_upload_ttl);
  return query select p_submission_id, true, 'CREATED';
end;
$$;
revoke all on function public.create_challenge_submission(uuid, uuid, uuid, text, text, text, bigint, text, boolean, boolean, interval)
  from public, anon, authenticated;
grant execute on function public.create_challenge_submission(uuid, uuid, uuid, text, text, text, bigint, text, boolean, boolean, interval)
  to service_role;

-- ---------------------------------------------------------------------------
-- Rewards (REW-01/02). Inventory counters live on the reward row and are only
-- changed inside the allocation/redemption/expiry functions below (ADR-010).
-- ---------------------------------------------------------------------------
create table public.rewards (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null,
  brand_id uuid not null,
  challenge_id uuid not null,
  title text not null check (char_length(title) between 2 and 120),
  description text check (description is null or char_length(description) <= 2000),
  terms text check (terms is null or char_length(terms) <= 4000),
  total_quantity integer not null check (total_quantity between 1 and 1000000),
  allocated_count integer not null default 0,
  redeemed_count integer not null default 0,
  redemption_location text check (redemption_location is null or char_length(redemption_location) <= 300),
  redemption_expires_at timestamptz,
  allocation_ttl_hours integer check (allocation_ttl_hours is null or allocation_ttl_hours between 1 and 8760),
  return_expired_to_stock boolean not null default false,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rewards_scope_fk foreign key (festival_id, brand_id, challenge_id) references public.challenges (festival_id, brand_id, id),
  constraint rewards_inventory_valid check (allocated_count >= 0 and allocated_count <= total_quantity
                                            and redeemed_count >= 0 and redeemed_count <= allocated_count)
);
create unique index rewards_one_active_per_challenge on public.rewards (challenge_id) where status = 'ACTIVE';
create trigger rewards_set_updated_at before update on public.rewards
  for each row execute function private.set_updated_at();

create type public.reward_allocation_status as enum ('ALLOCATED', 'REDEEMED', 'EXPIRED', 'REVOKED');

create table public.reward_allocations (
  id uuid primary key,
  reward_id uuid not null references public.rewards (id) on delete restrict,
  festival_id uuid not null,
  brand_id uuid not null,
  challenge_id uuid not null,
  submission_id uuid not null unique references public.challenge_submissions (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  code_hash text not null unique check (char_length(code_hash) = 64),
  status public.reward_allocation_status not null default 'ALLOCATED',
  allocated_at timestamptz not null default now(),
  expires_at timestamptz,
  redeemed_at timestamptz,
  redeemed_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint reward_allocations_redeemed_consistent check ((status = 'REDEEMED') = (redeemed_at is not null))
);
create index reward_allocations_user_idx on public.reward_allocations (user_id, allocated_at desc);
create index reward_allocations_challenge_user_idx on public.reward_allocations (challenge_id, user_id);
create index reward_allocations_expiry_idx on public.reward_allocations (expires_at) where status = 'ALLOCATED';
create trigger reward_allocations_set_updated_at before update on public.reward_allocations
  for each row execute function private.set_updated_at();

create table public.reward_events (
  id bigint generated always as identity primary key,
  reward_id uuid not null references public.rewards (id) on delete restrict,
  allocation_id uuid references public.reward_allocations (id) on delete restrict,
  festival_id uuid not null,
  brand_id uuid not null,
  event_type text not null check (event_type in ('ALLOCATED', 'OUT_OF_STOCK', 'LIMIT_REACHED', 'REDEEMED',
    'REDEMPTION_REJECTED', 'EXPIRED', 'REVOKED', 'STOCK_CHANGED')),
  actor_user_id uuid references public.profiles (id) on delete set null,
  details jsonb not null default '{}'::jsonb check (pg_column_size(details) <= 2048),
  created_at timestamptz not null default now()
);
create index reward_events_reward_idx on public.reward_events (reward_id, created_at desc);
create trigger reward_events_append_only before update or delete on public.reward_events
  for each row execute function private.reject_audit_mutation();

-- Transactional, idempotent allocation (REW-03/06). The application generates the
-- allocation id and code hash; retries with the same submission return the same result.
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
  if v_s.validation_status <> 'APPROVED' or v_s.moderation_status <> 'PASSED' then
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
revoke all on function public.allocate_reward(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.allocate_reward(uuid, uuid, text) to service_role;

-- Atomic redemption by brand staff (REW-05/06).
create or replace function public.redeem_reward(p_code_hash text, p_brand_id uuid, p_staff_user_id uuid,
                                                p_correlation_id text default null)
returns table (outcome text, allocation_id uuid, reward_title text, redeemed_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a record;
  v_title text;
begin
  select * into v_a from public.reward_allocations where code_hash = p_code_hash for update;
  if v_a.id is null then
    return query select 'INVALID_CODE'::text, null::uuid, null::text, null::timestamptz; return;
  end if;
  if v_a.brand_id <> p_brand_id then
    return query select 'UNAUTHORIZED_BRAND'::text, null::uuid, null::text, null::timestamptz; return;
  end if;
  select title into v_title from public.rewards where id = v_a.reward_id;
  if v_a.status = 'REDEEMED' then
    return query select 'ALREADY_REDEEMED'::text, v_a.id, v_title, v_a.redeemed_at; return;
  end if;
  if v_a.status = 'REVOKED' then
    return query select 'REVOKED_CODE'::text, v_a.id, null::text, null::timestamptz; return;
  end if;
  if v_a.status = 'EXPIRED' or (v_a.expires_at is not null and v_a.expires_at <= now()) then
    return query select 'EXPIRED_CODE'::text, v_a.id, null::text, null::timestamptz; return;
  end if;
  update public.reward_allocations set status = 'REDEEMED', redeemed_at = now(), redeemed_by = p_staff_user_id
    where id = v_a.id;
  update public.rewards set redeemed_count = redeemed_count + 1 where id = v_a.reward_id;
  insert into public.reward_events (reward_id, allocation_id, festival_id, brand_id, event_type, actor_user_id)
    values (v_a.reward_id, v_a.id, v_a.festival_id, v_a.brand_id, 'REDEEMED', p_staff_user_id);
  perform private.write_audit('user', p_staff_user_id, v_a.festival_id, 'reward.redeemed', 'reward_allocation',
    v_a.id::text, p_correlation_id, jsonb_build_object('brand_id', p_brand_id));
  return query select 'REDEEMED'::text, v_a.id, v_title, now();
end;
$$;
revoke all on function public.redeem_reward(text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_reward(text, uuid, uuid, text) to service_role;

-- Expire allocations (REW-02); optionally returns stock, as configured per reward.
create or replace function public.expire_reward_allocations()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  v_a record;
begin
  for v_a in
    select a.id, a.reward_id, a.festival_id, a.brand_id, r.return_expired_to_stock
    from public.reward_allocations a join public.rewards r on r.id = a.reward_id
    where a.status = 'ALLOCATED' and a.expires_at is not null and a.expires_at <= now()
    for update of a, r skip locked
  loop
    update public.reward_allocations set status = 'EXPIRED' where id = v_a.id;
    if v_a.return_expired_to_stock then
      update public.rewards set allocated_count = allocated_count - 1 where id = v_a.reward_id;
    end if;
    insert into public.reward_events (reward_id, allocation_id, festival_id, brand_id, event_type, details)
      values (v_a.reward_id, v_a.id, v_a.festival_id, v_a.brand_id, 'EXPIRED',
              jsonb_build_object('returned_to_stock', v_a.return_expired_to_stock));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.expire_reward_allocations() from public, anon, authenticated;
grant execute on function public.expire_reward_allocations() to service_role;

-- ---------------------------------------------------------------------------
-- AI usage and cost tracking (AI-08). No image contents, prompts or URLs.
-- ---------------------------------------------------------------------------
create table public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid references public.festivals (id) on delete restrict,
  brand_id uuid references public.brands (id) on delete restrict,
  challenge_id uuid references public.challenges (id) on delete restrict,
  submission_id uuid references public.challenge_submissions (id) on delete set null,
  photo_id uuid references public.photos (id) on delete set null,
  purpose text not null check (purpose in ('festival_photo', 'brand_challenge', 'evaluation')),
  operation text not null check (operation in ('VISUAL_VALIDATION', 'MODERATION')),
  provider text not null,
  model text,
  request_id text,
  input_units integer,
  output_units integer,
  estimated_cost numeric(12, 6),
  currency text not null default 'USD',
  pricing_version text,
  duration_ms integer,
  status text not null check (status in ('SUCCEEDED', 'FAILED', 'TIMEOUT', 'RATE_LIMITED', 'REFUSED',
                                         'INVALID_RESPONSE', 'BUDGET_EXCEEDED')),
  error_category text,
  correlation_id text,
  created_at timestamptz not null default now()
);
create index ai_usage_logs_festival_idx on public.ai_usage_logs (festival_id, created_at desc);
create index ai_usage_logs_challenge_idx on public.ai_usage_logs (challenge_id, created_at desc) where challenge_id is not null;

-- Request budget check (AI-08): counts billable calls in the last 24h.
create or replace function public.ai_budget_status(p_festival_id uuid, p_challenge_id uuid)
returns table (festival_requests_24h integer, challenge_requests_24h integer, festival_cost_24h numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::integer from public.ai_usage_logs
       where festival_id = p_festival_id and created_at > now() - interval '24 hours' and status <> 'BUDGET_EXCEEDED'),
    (select count(*)::integer from public.ai_usage_logs
       where p_challenge_id is not null and challenge_id = p_challenge_id and created_at > now() - interval '24 hours'
         and status <> 'BUDGET_EXCEEDED'),
    (select coalesce(sum(estimated_cost), 0) from public.ai_usage_logs
       where festival_id = p_festival_id and created_at > now() - interval '24 hours');
$$;
revoke all on function public.ai_budget_status(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ai_budget_status(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Brand exports (STAT-08/09): CSV reports and photo ZIP archives, generated async.
-- ---------------------------------------------------------------------------
create table public.brand_exports (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null,
  brand_id uuid not null,
  challenge_id uuid references public.challenges (id) on delete restrict,
  kind text not null check (kind in ('REPORT_CSV', 'PHOTO_ZIP')),
  status text not null default 'QUEUED' check (status in ('QUEUED', 'PROCESSING', 'READY', 'FAILED', 'EXPIRED')),
  params jsonb not null default '{}'::jsonb check (pg_column_size(params) <= 2048),
  file_keys text[] not null default '{}',
  item_count integer,
  requested_by uuid references public.profiles (id) on delete set null,
  error_code text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint brand_exports_brand_fk foreign key (festival_id, brand_id) references public.festival_brands (festival_id, brand_id)
);
create index brand_exports_brand_idx on public.brand_exports (brand_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS for Developer 2 tables. Fans read only their own submissions and rewards
-- (without code hashes); brand members read their brand's data; writes go
-- through server workflows (service role) or SECURITY DEFINER functions.
-- ---------------------------------------------------------------------------
alter table public.challenge_submissions enable row level security;
alter table public.challenge_submission_rule_results enable row level security;
alter table public.challenge_submission_review_events enable row level security;
alter table public.rewards enable row level security;
alter table public.reward_allocations enable row level security;
alter table public.reward_events enable row level security;
alter table public.ai_usage_logs enable row level security;
alter table public.brand_exports enable row level security;
revoke all on public.challenge_submissions, public.challenge_submission_rule_results, public.challenge_submission_review_events,
  public.rewards, public.reward_allocations, public.reward_events, public.ai_usage_logs, public.brand_exports
  from anon, authenticated;

grant select (id, festival_id, brand_id, challenge_id, challenge_version_id, user_id, processing_status, validation_status,
              moderation_status, reward_status, reason_codes, submitted_at, validated_at, created_at, updated_at)
  on public.challenge_submissions to authenticated;
create policy challenge_submissions_select on public.challenge_submissions for select to authenticated
  using (user_id = (select auth.uid())
         or (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
         or ((select private.has_brand_role(brand_id, enum_range(null::public.brand_role)))
             and validation_status = 'APPROVED' and moderation_status = 'PASSED'));

grant select (id, festival_id, brand_id, challenge_id, title, description, terms, total_quantity, allocated_count,
              redeemed_count, redemption_location, redemption_expires_at, status, created_at, updated_at)
  on public.rewards to authenticated;
create policy rewards_select on public.rewards for select to authenticated
  using ((select private.has_brand_role(brand_id, enum_range(null::public.brand_role)))
         or (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

grant select (id, reward_id, festival_id, brand_id, challenge_id, submission_id, user_id, status, allocated_at, expires_at,
              redeemed_at, updated_at)
  on public.reward_allocations to authenticated;
create policy reward_allocations_select on public.reward_allocations for select to authenticated
  using (user_id = (select auth.uid())
         or (select private.has_brand_role(brand_id, array['OWNER', 'MANAGER']::public.brand_role[])));

grant select on public.brand_exports to authenticated;
create policy brand_exports_select on public.brand_exports for select to authenticated
  using ((select private.has_brand_role(brand_id, array['OWNER', 'MANAGER']::public.brand_role[])));

-- ---------------------------------------------------------------------------
-- Public challenge listing with reward availability (replaces the version in
-- the brands_challenges migration, which ran before rewards existed).
-- ---------------------------------------------------------------------------
create or replace function public.list_public_challenges(p_festival_slug text, p_limit integer default 30, p_after_id uuid default null)
returns table (
  id uuid, slug text, title text, description text, instructions text, status public.challenge_status,
  starts_at timestamptz, ends_at timestamptz, template_id text, brand_name text, brand_slug text,
  brand_description text, reward_title text, reward_description text, reward_available boolean,
  requires_age_confirmation boolean, gps_policy text, rule_types text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.slug, c.title, c.description, c.instructions, c.status, c.starts_at, c.ends_at, c.template_id,
         b.name, b.slug, b.description, r.title, r.description,
         case when r.id is null then null else r.allocated_count < r.total_quantity end,
         c.requires_age_confirmation, c.gps_policy,
         array(select distinct x ->> 'type' from public.challenge_versions v, jsonb_array_elements(v.rules) x
               where v.id = c.current_version_id)
  from public.challenges c
  join public.festivals f on f.id = c.festival_id
  join public.brands b on b.id = c.brand_id and b.status = 'ACTIVE'
  join public.festival_brands fb on fb.festival_id = c.festival_id and fb.brand_id = c.brand_id and fb.status = 'ACTIVE'
  left join public.rewards r on r.challenge_id = c.id and r.status = 'ACTIVE'
  where f.slug = p_festival_slug and f.status in ('PUBLISHED', 'ACTIVE')
    and c.status in ('SCHEDULED', 'ACTIVE')
    and (p_after_id is null or c.id > p_after_id)
  order by c.id
  limit least(greatest(p_limit, 1), 100);
$$;

-- ---------------------------------------------------------------------------
-- Shared invitation acceptance (AUTH-05 + BRAND-07). The caller must be signed in
-- with the invited email address. Duplicate memberships are reactivated, not duplicated.
-- ---------------------------------------------------------------------------
create or replace function public.accept_invitation(p_token_hash text, p_correlation_id text default null)
returns table (invitation_id uuid, kind public.invitation_kind, festival_id uuid, role public.festival_role,
               brand_id uuid, artist_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_email text;
  v_inv record;
begin
  if v_caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select lower(email) into v_email from auth.users where id = v_caller;
  select * into v_inv from public.invitations where token_hash = p_token_hash for update;
  if v_inv.id is null or v_inv.revoked_at is not null or v_inv.accepted_at is not null
     or v_inv.expires_at <= now() or v_inv.email <> v_email then
    raise exception 'invalid invitation' using errcode = '22023', hint = 'INVALID_INVITATION';
  end if;

  if v_inv.kind = 'FESTIVAL_ROLE' then
    insert into public.festival_memberships (festival_id, user_id, role, granted_by)
    values (v_inv.festival_id, v_caller, v_inv.role, v_inv.invited_by)
    on conflict on constraint festival_memberships_unique
      do update set status = 'ACTIVE', revoked_at = null, granted_by = excluded.granted_by;
    if v_inv.artist_id is not null then
      insert into public.artist_accounts (artist_id, user_id) values (v_inv.artist_id, v_caller)
      on conflict on constraint artist_accounts_uq do update set status = 'ACTIVE';
    end if;
  else
    insert into public.brand_memberships (brand_id, user_id, role, granted_by)
    values (v_inv.brand_id, v_caller, v_inv.brand_role::public.brand_role, v_inv.invited_by)
    on conflict on constraint brand_memberships_uq
      do update set status = 'ACTIVE', revoked_at = null, role = excluded.role, granted_by = excluded.granted_by;
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_caller where id = v_inv.id;
  perform private.write_audit('user', v_caller, v_inv.festival_id, 'invitation.accepted', 'invitation', v_inv.id::text,
    p_correlation_id, jsonb_build_object('kind', v_inv.kind, 'role', coalesce(v_inv.role::text, v_inv.brand_role)));
  return query select v_inv.id, v_inv.kind, v_inv.festival_id, v_inv.role, v_inv.brand_id, v_inv.artist_id;
end;
$$;
revoke all on function public.accept_invitation(text, text) from public, anon;
grant execute on function public.accept_invitation(text, text) to authenticated;
