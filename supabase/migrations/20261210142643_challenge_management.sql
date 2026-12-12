-- CHALL-01/02/04/05 — Atomic challenge creation, details update and rule versioning.
-- Rule *shapes* are validated in the application (src/modules/challenges/domain/rules.ts);
-- these functions enforce authorization, scope (zones of the festival, assets of the brand)
-- and immutability of published versions.
-- Owner: Developer 2.

create or replace function private.require_brand_manager(p_brand_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not private.has_brand_role(p_brand_id, array['OWNER', 'MANAGER']::public.brand_role[]) then
    raise exception 'brand not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function private.require_brand_manager(uuid) from public;
grant execute on function private.require_brand_manager(uuid) to authenticated, service_role;

-- Replaces the zone / reference-asset links of a version (ids are validated by FKs:
-- zones must belong to the festival, assets to the brand).
create or replace function private.link_challenge_version(
  p_version_id uuid, p_festival_id uuid, p_brand_id uuid, p_zone_ids uuid[], p_asset_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.challenge_version_zones where version_id = p_version_id;
  delete from public.challenge_reference_assets where version_id = p_version_id;
  insert into public.challenge_version_zones (version_id, festival_id, zone_id)
    select p_version_id, p_festival_id, z from unnest(coalesce(p_zone_ids, '{}')) z
    on conflict do nothing;
  if exists (
    select 1 from unnest(coalesce(p_zone_ids, '{}')) z
    left join public.festival_zones fz on fz.id = z and fz.festival_id = p_festival_id and fz.archived_at is null
    where fz.id is null
  ) then
    raise exception 'zone not found in festival' using errcode = '23503', hint = 'UNKNOWN_ZONE';
  end if;
  insert into public.challenge_reference_assets (version_id, brand_id, brand_asset_id)
    select p_version_id, p_brand_id, a from unnest(coalesce(p_asset_ids, '{}')) a
    on conflict do nothing;
  if exists (
    select 1 from unnest(coalesce(p_asset_ids, '{}')) a
    left join public.brand_assets ba on ba.id = a and ba.brand_id = p_brand_id and ba.deleted_at is null
    where ba.id is null
  ) then
    raise exception 'asset not found for brand' using errcode = '23503', hint = 'UNKNOWN_ASSET';
  end if;
end;
$$;
revoke all on function private.link_challenge_version(uuid, uuid, uuid, uuid[], uuid[]) from public;

create or replace function public.create_challenge(
  p_festival_id uuid,
  p_brand_id uuid,
  p_template_id text,
  p_title text,
  p_slug text,
  p_description text,
  p_instructions text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_max_winners integer,
  p_max_attempts integer,
  p_max_rewards integer,
  p_gps_policy text,
  p_requires_age boolean,
  p_rules jsonb,
  p_zone_ids uuid[],
  p_asset_ids uuid[],
  p_correlation_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_challenge uuid := gen_random_uuid();
  v_version uuid := gen_random_uuid();
begin
  perform private.require_brand_manager(p_brand_id);
  if not private.brand_active_in_festival(p_festival_id, p_brand_id) then
    raise exception 'brand is not active in this festival' using errcode = 'P0002';
  end if;
  insert into public.challenges (id, festival_id, brand_id, template_id, title, slug, description, instructions,
                                 starts_at, ends_at, max_winners, max_attempts_per_user, max_rewards_per_user,
                                 gps_policy, requires_age_confirmation, current_version_id, created_by)
  values (v_challenge, p_festival_id, p_brand_id, p_template_id, p_title, p_slug, p_description, p_instructions,
          p_starts_at, p_ends_at, p_max_winners, p_max_attempts, p_max_rewards, p_gps_policy, p_requires_age,
          v_version, v_caller);
  insert into public.challenge_versions (id, challenge_id, version, rules, created_by)
  values (v_version, v_challenge, 1, p_rules, v_caller);
  perform private.link_challenge_version(v_version, p_festival_id, p_brand_id, p_zone_ids, p_asset_ids);
  perform private.write_audit(case when v_caller is null then 'operator' else 'user' end, v_caller, p_festival_id,
    'challenge.created', 'challenge', v_challenge::text, p_correlation_id, jsonb_build_object('brand_id', p_brand_id));
  return v_challenge;
end;
$$;
revoke all on function public.create_challenge(uuid, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, integer, integer, text, boolean, jsonb, uuid[], uuid[], text) from public, anon;
grant execute on function public.create_challenge(uuid, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, integer, integer, text, boolean, jsonb, uuid[], uuid[], text) to authenticated, service_role;

-- Details update. NULL keeps the current value. Slug and template change only while DRAFT.
create or replace function public.update_challenge(
  p_challenge_id uuid,
  p_title text default null,
  p_slug text default null,
  p_description text default null,
  p_instructions text default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_max_winners integer default null,
  p_max_attempts integer default null,
  p_max_rewards integer default null,
  p_gps_policy text default null,
  p_requires_age boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c record;
begin
  select id, brand_id, status into v_c from public.challenges where id = p_challenge_id for update;
  if v_c.id is null then
    raise exception 'challenge not found' using errcode = 'P0002';
  end if;
  perform private.require_brand_manager(v_c.brand_id);
  if v_c.status in ('ENDED', 'ARCHIVED') then
    raise exception 'challenge is closed' using errcode = '22023', hint = 'CHALLENGE_CLOSED';
  end if;
  if p_slug is not null and v_c.status <> 'DRAFT' then
    raise exception 'slug can only change while draft' using errcode = '22023', hint = 'CHALLENGE_PUBLISHED';
  end if;
  update public.challenges set
    title = coalesce(p_title, title),
    slug = coalesce(p_slug, slug),
    description = coalesce(p_description, description),
    instructions = coalesce(p_instructions, instructions),
    starts_at = coalesce(p_starts_at, starts_at),
    ends_at = coalesce(p_ends_at, ends_at),
    max_winners = coalesce(p_max_winners, max_winners),
    max_attempts_per_user = coalesce(p_max_attempts, max_attempts_per_user),
    max_rewards_per_user = coalesce(p_max_rewards, max_rewards_per_user),
    gps_policy = coalesce(p_gps_policy, gps_policy),
    requires_age_confirmation = coalesce(p_requires_age, requires_age_confirmation)
  where id = p_challenge_id;
end;
$$;
revoke all on function public.update_challenge(uuid, text, text, text, text, timestamptz, timestamptz, integer, integer,
  integer, text, boolean) from public, anon;
grant execute on function public.update_challenge(uuid, text, text, text, text, timestamptz, timestamptz, integer, integer,
  integer, text, boolean) to authenticated, service_role;

-- New rules. An unlocked (never published) version is edited in place; a locked one is
-- never touched: a new version is created and applies to future submissions only.
create or replace function public.set_challenge_rules(
  p_challenge_id uuid, p_rules jsonb, p_zone_ids uuid[], p_asset_ids uuid[], p_correlation_id text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_c record;
  v_v record;
  v_new uuid;
  v_number integer;
begin
  select id, festival_id, brand_id, status, current_version_id into v_c
    from public.challenges where id = p_challenge_id for update;
  if v_c.id is null then
    raise exception 'challenge not found' using errcode = 'P0002';
  end if;
  perform private.require_brand_manager(v_c.brand_id);
  if v_c.status in ('ENDED', 'ARCHIVED') then
    raise exception 'challenge is closed' using errcode = '22023', hint = 'CHALLENGE_CLOSED';
  end if;
  select id, version, locked_at into v_v from public.challenge_versions where id = v_c.current_version_id;

  if v_v.id is not null and v_v.locked_at is null then
    update public.challenge_versions set rules = p_rules where id = v_v.id;
    perform private.link_challenge_version(v_v.id, v_c.festival_id, v_c.brand_id, p_zone_ids, p_asset_ids);
    v_number := v_v.version;
  else
    select coalesce(max(version), 0) + 1 into v_number from public.challenge_versions where challenge_id = p_challenge_id;
    insert into public.challenge_versions (challenge_id, version, rules, created_by)
      values (p_challenge_id, v_number, p_rules, v_caller) returning id into v_new;
    perform private.link_challenge_version(v_new, v_c.festival_id, v_c.brand_id, p_zone_ids, p_asset_ids);
    -- Published challenges keep using immutable versions.
    if v_c.status in ('SCHEDULED', 'ACTIVE', 'PAUSED') then
      if exists (
        select 1 from public.challenge_reference_assets ra join public.brand_assets a on a.id = ra.brand_asset_id
        where ra.version_id = v_new and a.status <> 'READY'
      ) then
        raise exception 'reference assets are not ready' using errcode = '22023', hint = 'CHALLENGE_NOT_READY';
      end if;
      update public.challenge_versions set locked_at = now() where id = v_new;
    end if;
    update public.challenges set current_version_id = v_new where id = p_challenge_id;
  end if;
  perform private.write_audit(case when v_caller is null then 'operator' else 'user' end, v_caller, v_c.festival_id,
    'challenge.rules_changed', 'challenge', p_challenge_id::text, p_correlation_id,
    jsonb_build_object('version', v_number, 'brand_id', v_c.brand_id));
  return v_number;
end;
$$;
revoke all on function public.set_challenge_rules(uuid, jsonb, uuid[], uuid[], text) from public, anon;
grant execute on function public.set_challenge_rules(uuid, jsonb, uuid[], uuid[], text) to authenticated, service_role;
