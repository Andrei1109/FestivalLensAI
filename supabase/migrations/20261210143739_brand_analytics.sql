-- STAT-04..07 — Brand analytics: aggregate-only, no user identities, no locations.
-- Callable by any member of the brand or by an organizer of the festival.
-- Owner: Developer 2.

create or replace function private.require_brand_or_organizer(p_brand_id uuid, p_festival_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return;
  end if;
  if not (private.has_brand_role(p_brand_id, enum_range(null::public.brand_role))
          or (p_festival_id is not null
              and private.has_festival_role(p_festival_id, array['ORGANIZER']::public.festival_role[])
              and exists (select 1 from public.festival_brands fb
                          where fb.festival_id = p_festival_id and fb.brand_id = p_brand_id))
          or private.is_platform_admin()) then
    raise exception 'brand not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function private.require_brand_or_organizer(uuid, uuid) from public;
grant execute on function private.require_brand_or_organizer(uuid, uuid) to authenticated, service_role;

-- One row per challenge of the brand (optionally one festival).
create or replace function public.brand_challenge_stats(p_brand_id uuid, p_festival_id uuid default null)
returns table (
  challenge_id uuid, festival_id uuid, title text, status public.challenge_status,
  submissions integer, participants integer, approved integer, rejected integer, manual_review integer,
  pending integer, failed integer, rewards_total integer, rewards_allocated integer, rewards_redeemed integer,
  rewards_expired integer, sponsor_photos integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_brand_or_organizer(p_brand_id, p_festival_id);
  return query
  select c.id, c.festival_id, c.title, c.status,
         count(s.id)::integer,
         count(distinct s.user_id)::integer,
         (count(s.id) filter (where s.validation_status = 'APPROVED'))::integer,
         (count(s.id) filter (where s.validation_status = 'REJECTED'))::integer,
         (count(s.id) filter (where s.validation_status = 'MANUAL_REVIEW'))::integer,
         (count(s.id) filter (where s.validation_status = 'PENDING' and s.processing_status not in ('FAILED', 'UPLOAD_MISSING')))::integer,
         (count(s.id) filter (where s.processing_status = 'FAILED'))::integer,
         coalesce((select r.total_quantity from public.rewards r where r.challenge_id = c.id and r.status = 'ACTIVE'), 0),
         (select count(*)::integer from public.reward_allocations a where a.challenge_id = c.id and a.status <> 'REVOKED'),
         (select count(*)::integer from public.reward_allocations a where a.challenge_id = c.id and a.status = 'REDEEMED'),
         (select count(*)::integer from public.reward_allocations a where a.challenge_id = c.id and a.status = 'EXPIRED'),
         (count(s.id) filter (where s.validation_status = 'APPROVED' and s.moderation_status = 'PASSED'
                               and s.sponsor_photo_access_consent and s.sponsor_access_revoked_at is null))::integer
  from public.challenges c
  left join public.challenge_submissions s on s.challenge_id = c.id and s.processing_status <> 'UPLOAD_MISSING'
  where c.brand_id = p_brand_id and (p_festival_id is null or c.festival_id = p_festival_id)
  group by c.id
  order by c.created_at;
end;
$$;
revoke all on function public.brand_challenge_stats(uuid, uuid) from public, anon;
grant execute on function public.brand_challenge_stats(uuid, uuid) to authenticated, service_role;

-- Daily submissions / approvals / redemptions for one challenge (≤ 93 days).
create or replace function public.challenge_daily_stats(p_challenge_id uuid, p_from date, p_to date)
returns table (day date, submissions integer, approved integer, redeemed integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c record;
begin
  select id, brand_id, festival_id into v_c from public.challenges where id = p_challenge_id;
  if v_c.id is null then
    raise exception 'challenge not found' using errcode = 'P0002';
  end if;
  perform private.require_brand_or_organizer(v_c.brand_id, v_c.festival_id);
  if p_to < p_from or p_to - p_from > 93 then
    raise exception 'invalid range' using errcode = '22023', hint = 'INVALID_RANGE';
  end if;
  return query
  select d::date,
         (select count(*)::integer from public.challenge_submissions s
           where s.challenge_id = p_challenge_id and s.submitted_at >= d and s.submitted_at < d + interval '1 day'),
         (select count(*)::integer from public.challenge_submissions s
           where s.challenge_id = p_challenge_id and s.validation_status = 'APPROVED'
             and s.validated_at >= d and s.validated_at < d + interval '1 day'),
         (select count(*)::integer from public.reward_allocations a
           where a.challenge_id = p_challenge_id and a.redeemed_at >= d and a.redeemed_at < d + interval '1 day')
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d;
end;
$$;
revoke all on function public.challenge_daily_stats(uuid, date, date) from public, anon;
grant execute on function public.challenge_daily_stats(uuid, date, date) to authenticated, service_role;
