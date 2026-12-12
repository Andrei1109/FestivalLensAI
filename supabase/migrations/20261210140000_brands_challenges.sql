-- BRAND-01..07, CHALL-01..08 — Brands, brand memberships, festival assignments,
-- brand assets and zones; challenge templates, challenges and immutable rule versions.
-- Owner: Developer 2.

create type public.brand_role as enum ('OWNER', 'MANAGER', 'STAFF');
create type public.festival_brand_status as enum ('ACTIVE', 'INACTIVE', 'REVOKED');

create table public.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 80),
  description text check (description is null or char_length(description) <= 3000),
  website_url text check (website_url is null or (website_url ~ '^https://[^\s]+$' and char_length(website_url) <= 500)),
  logo_asset_id uuid,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'ARCHIVED')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger brands_set_updated_at before update on public.brands
  for each row execute function private.set_updated_at();

create table public.brand_memberships (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.brand_role not null,
  status public.membership_status not null default 'ACTIVE',
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint brand_memberships_uq unique (brand_id, user_id),
  constraint brand_memberships_revoked_consistent check ((status = 'REVOKED') = (revoked_at is not null))
);
create index brand_memberships_user_idx on public.brand_memberships (user_id) where status = 'ACTIVE';
create trigger brand_memberships_set_updated_at before update on public.brand_memberships
  for each row execute function private.set_updated_at();

create table public.festival_brands (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  brand_id uuid not null references public.brands (id) on delete restrict,
  status public.festival_brand_status not null default 'ACTIVE',
  assigned_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint festival_brands_uq unique (festival_id, brand_id)
);
create index festival_brands_brand_idx on public.festival_brands (brand_id);
create trigger festival_brands_set_updated_at before update on public.festival_brands
  for each row execute function private.set_updated_at();

create type public.brand_asset_kind as enum ('LOGO', 'PRODUCT_REFERENCE', 'BOOTH_REFERENCE', 'CHALLENGE_REFERENCE');

create table public.brand_assets (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete restrict,
  kind public.brand_asset_kind not null,
  label text check (label is null or char_length(label) <= 120),
  storage_key text not null unique,
  declared_content_type text not null check (declared_content_type in ('image/jpeg', 'image/png', 'image/webp')),
  declared_size_bytes bigint not null check (declared_size_bytes > 0),
  status text not null default 'PENDING_UPLOAD' check (status in ('PENDING_UPLOAD', 'READY', 'REJECTED', 'DELETED')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint brand_assets_brand_id_uq unique (brand_id, id)
);
create trigger brand_assets_set_updated_at before update on public.brand_assets
  for each row execute function private.set_updated_at();

alter table public.brands
  add constraint brands_logo_fk foreign key (id, logo_asset_id) references public.brand_assets (brand_id, id);

alter table public.invitations
  add constraint invitations_brand_fk foreign key (brand_id) references public.brands (id) on delete restrict;

-- Brand zones (BRAND-05): EXTERNAL / STAGE / FESTIVAL_BOUNDARY zones permitted for a brand.
create table public.brand_zone_associations (
  festival_id uuid not null,
  brand_id uuid not null,
  zone_id uuid not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (festival_id, brand_id, zone_id),
  constraint brand_zone_associations_zone_fk foreign key (festival_id, zone_id) references public.festival_zones (festival_id, id),
  constraint brand_zone_associations_brand_fk foreign key (festival_id, brand_id) references public.festival_brands (festival_id, brand_id)
);

-- ---------------------------------------------------------------------------
-- Brand authorization helpers (BRAND-06)
-- ---------------------------------------------------------------------------
create or replace function private.has_brand_role(p_brand_id uuid, p_roles public.brand_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.brand_memberships m
    join public.brands b on b.id = m.brand_id and b.status = 'ACTIVE'
    where m.brand_id = p_brand_id and m.user_id = (select auth.uid()) and m.status = 'ACTIVE'
      and m.role = any (p_roles)
  );
$$;

create or replace function private.brand_active_in_festival(p_festival_id uuid, p_brand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.festival_brands fb
    where fb.festival_id = p_festival_id and fb.brand_id = p_brand_id and fb.status = 'ACTIVE'
  );
$$;

-- Organizer of any festival the brand is (or was) assigned to.
create or replace function private.is_brand_festival_organizer(p_brand_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.festival_brands fb
    where fb.brand_id = p_brand_id
      and private.has_festival_role(fb.festival_id, array['ORGANIZER']::public.festival_role[])
  );
$$;

revoke all on function private.has_brand_role(uuid, public.brand_role[]) from public;
revoke all on function private.brand_active_in_festival(uuid, uuid) from public;
revoke all on function private.is_brand_festival_organizer(uuid) from public;
grant execute on function private.has_brand_role(uuid, public.brand_role[]) to authenticated, service_role;
grant execute on function private.brand_active_in_festival(uuid, uuid) to authenticated, service_role;
grant execute on function private.is_brand_festival_organizer(uuid) to authenticated, service_role;

-- Organizer creates a brand and assigns it to their festival (BRAND-02/03).
create or replace function public.create_festival_brand(
  p_festival_id uuid, p_name text, p_slug text, p_description text default null, p_website_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_brand uuid;
begin
  if v_caller is not null and not private.has_festival_role(p_festival_id, array['ORGANIZER']::public.festival_role[]) then
    raise exception 'festival not found' using errcode = 'P0002';
  end if;
  insert into public.brands (name, slug, description, website_url, created_by)
  values (p_name, p_slug, p_description, p_website_url, v_caller) returning id into v_brand;
  insert into public.festival_brands (festival_id, brand_id, assigned_by) values (p_festival_id, v_brand, v_caller);
  perform private.write_audit(case when v_caller is null then 'operator' else 'user' end, v_caller, p_festival_id,
    'brand.created', 'brand', v_brand::text, null, '{}'::jsonb);
  return v_brand;
end;
$$;
revoke all on function public.create_festival_brand(uuid, text, text, text, text) from public, anon;
grant execute on function public.create_festival_brand(uuid, text, text, text, text) to authenticated, service_role;

-- Organizer assigns an existing brand / changes its festival status.
create or replace function public.set_festival_brand_status(
  p_festival_id uuid, p_brand_id uuid, p_status public.festival_brand_status
)
returns public.festival_brand_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
begin
  if v_caller is not null and not private.has_festival_role(p_festival_id, array['ORGANIZER']::public.festival_role[]) then
    raise exception 'festival not found' using errcode = 'P0002';
  end if;
  insert into public.festival_brands (festival_id, brand_id, status, assigned_by)
  values (p_festival_id, p_brand_id, p_status, v_caller)
  on conflict (festival_id, brand_id) do update set status = excluded.status;
  perform private.write_audit(case when v_caller is null then 'operator' else 'user' end, v_caller, p_festival_id,
    'brand.festival_status_changed', 'brand', p_brand_id::text, null, jsonb_build_object('status', p_status));
  return p_status;
end;
$$;
revoke all on function public.set_festival_brand_status(uuid, uuid, public.festival_brand_status) from public, anon;
grant execute on function public.set_festival_brand_status(uuid, uuid, public.festival_brand_status) to authenticated, service_role;

alter table public.brands enable row level security;
alter table public.brand_memberships enable row level security;
alter table public.festival_brands enable row level security;
alter table public.brand_assets enable row level security;
alter table public.brand_zone_associations enable row level security;
revoke all on public.brands, public.brand_memberships, public.festival_brands, public.brand_assets,
  public.brand_zone_associations from anon, authenticated;

grant select on public.brands to authenticated;
grant update (name, description, website_url, logo_asset_id) on public.brands to authenticated;
create policy brands_select on public.brands for select to authenticated
  using ((select private.has_brand_role(id, enum_range(null::public.brand_role)))
         or (select private.is_brand_festival_organizer(id)) or (select private.is_platform_admin()));
create policy brands_update on public.brands for update to authenticated
  using ((select private.has_brand_role(id, array['OWNER', 'MANAGER']::public.brand_role[]))
         or (select private.is_brand_festival_organizer(id)))
  with check ((select private.has_brand_role(id, array['OWNER', 'MANAGER']::public.brand_role[]))
         or (select private.is_brand_festival_organizer(id)));

grant select on public.brand_memberships to authenticated;
create policy brand_memberships_select on public.brand_memberships for select to authenticated
  using (user_id = (select auth.uid())
         or (select private.has_brand_role(brand_id, array['OWNER', 'MANAGER']::public.brand_role[]))
         or (select private.is_brand_festival_organizer(brand_id)));

grant select on public.festival_brands to authenticated;
create policy festival_brands_select on public.festival_brands for select to authenticated
  using ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
         or (select private.has_brand_role(brand_id, enum_range(null::public.brand_role))));

grant select (id, brand_id, kind, label, declared_content_type, status, created_at, updated_at) on public.brand_assets to authenticated;
create policy brand_assets_select on public.brand_assets for select to authenticated
  using (deleted_at is null and ((select private.has_brand_role(brand_id, enum_range(null::public.brand_role)))
         or (select private.is_brand_festival_organizer(brand_id))));

grant select on public.brand_zone_associations to authenticated;
create policy brand_zone_associations_select on public.brand_zone_associations for select to authenticated
  using ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
         or (select private.has_brand_role(brand_id, enum_range(null::public.brand_role))));

-- ---------------------------------------------------------------------------
-- Challenges (CHALL-01..08)
-- ---------------------------------------------------------------------------
create table public.challenge_templates (
  id text primary key check (id ~ '^[a-z_]{3,40}$'),
  display_name text not null,
  description text not null,
  supported_rule_types text[] not null,
  required_rule_types text[] not null default '{}',
  default_rules jsonb not null default '[]'::jsonb check (jsonb_typeof(default_rules) = 'array'),
  schema_version integer not null default 1,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create type public.challenge_status as enum ('DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED', 'ARCHIVED');

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  brand_id uuid not null references public.brands (id) on delete restrict,
  template_id text references public.challenge_templates (id),
  title text not null check (char_length(title) between 3 and 120),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 80),
  description text not null check (char_length(description) between 1 and 2000),
  instructions text check (instructions is null or char_length(instructions) <= 2000),
  status public.challenge_status not null default 'DRAFT',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  max_winners integer check (max_winners is null or max_winners > 0),
  max_attempts_per_user integer not null default 3 check (max_attempts_per_user between 1 and 20),
  max_rewards_per_user integer not null default 1 check (max_rewards_per_user between 1 and 10),
  gps_policy text not null default 'MANUAL_REVIEW_IF_MISSING'
    check (gps_policy in ('REQUIRED', 'MANUAL_REVIEW_IF_MISSING', 'NOT_REQUIRED')),
  requires_age_confirmation boolean not null default false,
  current_version_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint challenges_window_valid check (ends_at > starts_at),
  constraint challenges_slug_uq unique (festival_id, slug),
  constraint challenges_scope_uq unique (festival_id, brand_id, id),
  constraint challenges_brand_fk foreign key (festival_id, brand_id) references public.festival_brands (festival_id, brand_id)
);
create index challenges_festival_status_idx on public.challenges (festival_id, status, starts_at);
create index challenges_brand_idx on public.challenges (brand_id, festival_id, created_at desc);
create trigger challenges_set_updated_at before update on public.challenges
  for each row execute function private.set_updated_at();

-- Immutable rule snapshots. A version is locked once the challenge is published;
-- later edits create a new version that applies to future submissions only.
create table public.challenge_versions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete restrict,
  version integer not null check (version > 0),
  schema_version integer not null default 1,
  rules jsonb not null check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) between 1 and 10
                              and pg_column_size(rules) <= 16384),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  locked_at timestamptz,
  constraint challenge_versions_uq unique (challenge_id, version),
  constraint challenge_versions_challenge_id_uq unique (challenge_id, id)
);

create or replace function private.protect_locked_challenge_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.locked_at is not null then
      raise exception 'locked challenge versions are immutable' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.locked_at is not null and (new.rules <> old.rules or new.schema_version <> old.schema_version
                                    or new.locked_at is distinct from old.locked_at) then
    raise exception 'locked challenge versions are immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger challenge_versions_protect before update or delete on public.challenge_versions
  for each row execute function private.protect_locked_challenge_version();

alter table public.challenges
  add constraint challenges_current_version_fk foreign key (id, current_version_id)
  references public.challenge_versions (challenge_id, id) deferrable initially deferred;

-- Zone and reference-asset links per version (integrity for ids used in rules).
create table public.challenge_version_zones (
  version_id uuid not null references public.challenge_versions (id) on delete cascade,
  festival_id uuid not null,
  zone_id uuid not null,
  primary key (version_id, zone_id),
  constraint challenge_version_zones_zone_fk foreign key (festival_id, zone_id) references public.festival_zones (festival_id, id)
);

create table public.challenge_reference_assets (
  version_id uuid not null references public.challenge_versions (id) on delete cascade,
  brand_id uuid not null,
  brand_asset_id uuid not null,
  primary key (version_id, brand_asset_id),
  constraint challenge_reference_assets_asset_fk foreign key (brand_id, brand_asset_id) references public.brand_assets (brand_id, id)
);

-- Lifecycle (CHALL-08)
--   DRAFT → SCHEDULED | ACTIVE | ARCHIVED
--   SCHEDULED → ACTIVE | DRAFT | ENDED
--   ACTIVE → PAUSED | ENDED
--   PAUSED → ACTIVE | ENDED
--   ENDED → ARCHIVED
create or replace function public.transition_challenge_status(
  p_challenge_id uuid, p_to public.challenge_status, p_correlation_id text default null
)
returns public.challenge_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_c record;
begin
  select id, festival_id, brand_id, status, current_version_id, starts_at, ends_at into v_c
    from public.challenges where id = p_challenge_id for update;
  if v_c.id is null or (v_caller is not null
      and not private.has_brand_role(v_c.brand_id, array['OWNER', 'MANAGER']::public.brand_role[])
      and not private.has_festival_role(v_c.festival_id, array['ORGANIZER']::public.festival_role[])) then
    raise exception 'challenge not found' using errcode = 'P0002';
  end if;
  if not (
    (v_c.status = 'DRAFT' and p_to in ('SCHEDULED', 'ACTIVE', 'ARCHIVED')) or
    (v_c.status = 'SCHEDULED' and p_to in ('ACTIVE', 'DRAFT', 'ENDED')) or
    (v_c.status = 'ACTIVE' and p_to in ('PAUSED', 'ENDED')) or
    (v_c.status = 'PAUSED' and p_to in ('ACTIVE', 'ENDED')) or
    (v_c.status = 'ENDED' and p_to = 'ARCHIVED')
  ) then
    raise exception 'invalid transition % -> %', v_c.status, p_to using errcode = '22023', hint = 'INVALID_TRANSITION';
  end if;
  if p_to in ('SCHEDULED', 'ACTIVE') then
    if v_c.current_version_id is null then
      raise exception 'challenge has no rules' using errcode = '22023', hint = 'CHALLENGE_NOT_READY';
    end if;
    if not private.brand_active_in_festival(v_c.festival_id, v_c.brand_id) then
      raise exception 'brand is not active in this festival' using errcode = '22023', hint = 'BRAND_NOT_ACTIVE';
    end if;
    if exists (
      select 1 from public.challenge_reference_assets ra
      join public.brand_assets a on a.id = ra.brand_asset_id
      where ra.version_id = v_c.current_version_id and a.status <> 'READY'
    ) then
      raise exception 'reference assets are not ready' using errcode = '22023', hint = 'CHALLENGE_NOT_READY';
    end if;
    if v_c.ends_at <= now() then
      raise exception 'challenge end time is in the past' using errcode = '22023', hint = 'CHALLENGE_NOT_READY';
    end if;
    update public.challenge_versions set locked_at = coalesce(locked_at, now()) where id = v_c.current_version_id;
  end if;
  update public.challenges
    set status = p_to,
        published_at = case when p_to in ('SCHEDULED', 'ACTIVE') then coalesce(published_at, now()) else published_at end
    where id = p_challenge_id;
  perform private.write_audit(case when v_caller is null then 'system' else 'user' end, v_caller, v_c.festival_id,
    'challenge.status_changed', 'challenge', p_challenge_id::text, p_correlation_id,
    jsonb_build_object('from', v_c.status, 'to', p_to, 'brand_id', v_c.brand_id));
  return p_to;
end;
$$;
revoke all on function public.transition_challenge_status(uuid, public.challenge_status, text) from public, anon;
grant execute on function public.transition_challenge_status(uuid, public.challenge_status, text) to authenticated, service_role;

-- Scheduler support: activate due SCHEDULED challenges and end expired ones (service role).
create or replace function public.challenge_schedule_tick()
returns table (activated integer, ended integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_activated integer;
  v_ended integer;
begin
  with a as (
    update public.challenges set status = 'ACTIVE'
    where status = 'SCHEDULED' and starts_at <= now() and ends_at > now() returning 1
  ) select count(*) into v_activated from a;
  with e as (
    update public.challenges set status = 'ENDED'
    where status in ('ACTIVE', 'PAUSED', 'SCHEDULED') and ends_at <= now() returning 1
  ) select count(*) into v_ended from e;
  return query select v_activated, v_ended;
end;
$$;
revoke all on function public.challenge_schedule_tick() from public, anon, authenticated;
grant execute on function public.challenge_schedule_tick() to service_role;

alter table public.challenge_templates enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_versions enable row level security;
alter table public.challenge_version_zones enable row level security;
alter table public.challenge_reference_assets enable row level security;
revoke all on public.challenge_templates, public.challenges, public.challenge_versions, public.challenge_version_zones,
  public.challenge_reference_assets from anon, authenticated;

grant select on public.challenge_templates to anon, authenticated;
create policy challenge_templates_select on public.challenge_templates for select to anon, authenticated using (active);

grant select on public.challenges to authenticated;
create policy challenges_select on public.challenges for select to authenticated
  using ((select private.has_brand_role(brand_id, enum_range(null::public.brand_role)))
         or (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

grant select on public.challenge_versions, public.challenge_version_zones, public.challenge_reference_assets to authenticated;
create policy challenge_versions_select on public.challenge_versions for select to authenticated
  using (exists (select 1 from public.challenges c where c.id = challenge_versions.challenge_id));
create policy challenge_version_zones_select on public.challenge_version_zones for select to authenticated
  using (exists (select 1 from public.challenge_versions v where v.id = challenge_version_zones.version_id));
create policy challenge_reference_assets_select on public.challenge_reference_assets for select to authenticated
  using (exists (select 1 from public.challenge_versions v where v.id = challenge_reference_assets.version_id));

-- Public read model (CHALL-09): published challenges of public festivals, public fields only.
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
         b.name, b.slug, b.description, null::text, null::text, null::boolean,
         c.requires_age_confirmation, c.gps_policy,
         array(select distinct r ->> 'type' from public.challenge_versions v, jsonb_array_elements(v.rules) r
               where v.id = c.current_version_id)
  from public.challenges c
  join public.festivals f on f.id = c.festival_id
  join public.brands b on b.id = c.brand_id and b.status = 'ACTIVE'
  join public.festival_brands fb on fb.festival_id = c.festival_id and fb.brand_id = c.brand_id and fb.status = 'ACTIVE'
  where f.slug = p_festival_slug and f.status in ('PUBLISHED', 'ACTIVE')
    and c.status in ('SCHEDULED', 'ACTIVE')
    and (p_after_id is null or c.id > p_after_id)
  order by c.id
  limit least(greatest(p_limit, 1), 100);
$$;
revoke all on function public.list_public_challenges(text, integer, uuid) from public;
grant execute on function public.list_public_challenges(text, integer, uuid) to anon, authenticated, service_role;
