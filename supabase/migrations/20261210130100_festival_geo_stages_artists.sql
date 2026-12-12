-- FEST-03/04/07/08/09, ART-01/02 — Zones (PostGIS), stages, artists, performances,
-- festival lifecycle. Owner: Developer 1. EXTERNAL zones are used by Developer 2.

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Zones. GeoJSON [lon, lat], WGS84 (SRID 4326), stored as MultiPolygon.
-- ---------------------------------------------------------------------------
create type public.zone_kind as enum ('FESTIVAL_BOUNDARY', 'STAGE', 'EXTERNAL');

create table public.festival_zones (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  kind public.zone_kind not null,
  name text not null check (char_length(name) between 1 and 120),
  owner_module text not null default 'core' check (owner_module in ('core', 'brands')),
  geom extensions.geometry(MultiPolygon, 4326) not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint festival_zones_festival_id_uq unique (festival_id, id),
  constraint festival_zones_geom_valid check (extensions.st_isvalid(geom) and not extensions.st_isempty(geom))
);
create index festival_zones_geom_gix on public.festival_zones using gist (geom);
create index festival_zones_festival_idx on public.festival_zones (festival_id, kind) where archived_at is null;
create unique index festival_zones_one_boundary_uidx
  on public.festival_zones (festival_id) where kind = 'FESTIVAL_BOUNDARY' and archived_at is null;

create trigger festival_zones_set_updated_at
  before update on public.festival_zones
  for each row execute function private.set_updated_at();

-- Parse + validate GeoJSON (Polygon/MultiPolygon). Returns the normalized geometry or a reason.
create or replace function public.geo_validate_geometry(p_geojson jsonb)
returns table (valid boolean, reason text, geom extensions.geometry)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_geom extensions.geometry;
  v_type text := p_geojson ->> 'type';
begin
  if v_type is null or v_type not in ('Polygon', 'MultiPolygon') then
    return query select false, 'INVALID_GEOJSON', null::extensions.geometry; return;
  end if;
  begin
    v_geom := extensions.st_setsrid(extensions.st_geomfromgeojson(p_geojson::text), 4326);
  exception when others then
    return query select false, 'INVALID_GEOJSON', null::extensions.geometry; return;
  end;
  if extensions.st_isempty(v_geom) then
    return query select false, 'EMPTY_GEOMETRY', null::extensions.geometry; return;
  end if;
  if extensions.st_xmin(v_geom) < -180 or extensions.st_xmax(v_geom) > 180
     or extensions.st_ymin(v_geom) < -90 or extensions.st_ymax(v_geom) > 90 then
    return query select false, 'COORDINATE_OUT_OF_RANGE', null::extensions.geometry; return;
  end if;
  if not extensions.st_isvalid(v_geom) then
    return query select false, 'SELF_INTERSECTION', null::extensions.geometry; return;
  end if;
  return query select true, null::text, extensions.st_multi(v_geom);
end;
$$;

-- Point-in-zone checks. Boundary points count as inside (ST_Covers).
create or replace function public.geo_point_in_zone(p_zone_id uuid, p_lat double precision, p_lon double precision)
returns table (status text, zone_id uuid, reason text)
language sql
stable
set search_path = ''
as $$
  select
    case when z.id is null then 'unknown'
         when extensions.st_covers(z.geom, extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326)) then 'inside'
         else 'outside' end,
    z.id,
    case when z.id is null then 'NO_ZONE_CONFIGURED'
         when extensions.st_covers(z.geom, extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326)) then null
         else 'OUTSIDE_ZONE' end
  from (select 1) dummy
  left join public.festival_zones z on z.id = p_zone_id and z.archived_at is null;
$$;

create or replace function public.geo_point_in_festival(p_festival_id uuid, p_lat double precision, p_lon double precision)
returns table (status text, zone_id uuid, reason text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_zone uuid;
begin
  select id into v_zone from public.festival_zones
    where festival_id = p_festival_id and kind = 'FESTIVAL_BOUNDARY' and archived_at is null;
  return query select * from public.geo_point_in_zone(v_zone, p_lat, p_lon);
end;
$$;

create or replace function public.geo_zone_geojson(p_zone_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select extensions.st_asgeojson(geom)::jsonb from public.festival_zones where id = p_zone_id;
$$;

revoke all on function public.geo_validate_geometry(jsonb) from public, anon;
revoke all on function public.geo_point_in_zone(uuid, double precision, double precision) from public, anon, authenticated;
revoke all on function public.geo_point_in_festival(uuid, double precision, double precision) from public, anon, authenticated;
revoke all on function public.geo_zone_geojson(uuid) from public, anon;
grant execute on function public.geo_validate_geometry(jsonb) to authenticated, service_role;
grant execute on function public.geo_point_in_zone(uuid, double precision, double precision) to service_role;
grant execute on function public.geo_point_in_festival(uuid, double precision, double precision) to service_role;
grant execute on function public.geo_zone_geojson(uuid) to authenticated, service_role;

-- Zone write helper: validates GeoJSON and checks the caller may manage zones.
create or replace function public.upsert_festival_zone(
  p_festival_id uuid,
  p_zone_id uuid,
  p_kind public.zone_kind,
  p_name text,
  p_geojson jsonb,
  p_owner_module text default 'core'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_check record;
  v_id uuid;
begin
  -- End users manage only core zones, and only as organizers. Brand zones are written by the
  -- brands module through the service role after its own authorization (v_caller is null).
  if v_caller is not null and (
       p_owner_module <> 'core'
       or not private.has_festival_role(p_festival_id, array['ORGANIZER']::public.festival_role[])
     ) then
    raise exception 'not allowed to manage zones' using errcode = '42501';
  end if;
  select * into v_check from public.geo_validate_geometry(p_geojson);
  if not v_check.valid then
    raise exception 'invalid geometry: %', v_check.reason using errcode = '22023', hint = v_check.reason;
  end if;
  if p_zone_id is null then
    insert into public.festival_zones (festival_id, kind, name, owner_module, geom, created_by)
    values (p_festival_id, p_kind, p_name, p_owner_module, v_check.geom, v_caller)
    returning id into v_id;
  else
    update public.festival_zones
      set name = coalesce(p_name, name), geom = v_check.geom
      where id = p_zone_id and festival_id = p_festival_id and archived_at is null
        and owner_module = p_owner_module and kind = p_kind
      returning id into v_id;
    if v_id is null then
      raise exception 'zone not found' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.upsert_festival_zone(uuid, uuid, public.zone_kind, text, jsonb, text) from public, anon;
grant execute on function public.upsert_festival_zone(uuid, uuid, public.zone_kind, text, jsonb, text) to authenticated, service_role;

alter table public.festival_zones enable row level security;
revoke all on public.festival_zones from anon, authenticated;
grant select (id, festival_id, kind, name, owner_module, created_at, updated_at, archived_at)
  on public.festival_zones to authenticated;
grant update (archived_at) on public.festival_zones to authenticated;

create policy festival_zones_select_members on public.festival_zones
  for select to authenticated
  using ((select private.is_festival_member(festival_id)) or (select private.is_platform_admin()));
create policy festival_zones_archive_organizers on public.festival_zones
  for update to authenticated
  using (owner_module = 'core' and (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])))
  with check (owner_module = 'core' and (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

-- ---------------------------------------------------------------------------
-- Stages (FEST-07)
-- ---------------------------------------------------------------------------
create table public.stages (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 120),
  description text check (description is null or char_length(description) <= 2000),
  zone_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint stages_festival_id_uq unique (festival_id, id),
  constraint stages_zone_fk foreign key (festival_id, zone_id) references public.festival_zones (festival_id, id)
);
create unique index stages_name_uidx on public.stages (festival_id, lower(name)) where archived_at is null;

create trigger stages_set_updated_at before update on public.stages
  for each row execute function private.set_updated_at();

create or replace function private.validate_stage_zone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind public.zone_kind;
  v_geom extensions.geometry;
  v_boundary extensions.geometry;
begin
  if new.zone_id is null then return new; end if;
  select kind, geom into v_kind, v_geom from public.festival_zones where id = new.zone_id;
  if v_kind <> 'STAGE' then
    raise exception 'stage zone must have kind STAGE' using errcode = '23514';
  end if;
  select geom into v_boundary from public.festival_zones
    where festival_id = new.festival_id and kind = 'FESTIVAL_BOUNDARY' and archived_at is null;
  if v_boundary is not null and not extensions.st_coveredby(v_geom, v_boundary) then
    raise exception 'stage zone must lie within the festival boundary' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger stages_validate_zone before insert or update of zone_id on public.stages
  for each row execute function private.validate_stage_zone();

alter table public.stages enable row level security;
revoke all on public.stages from anon, authenticated;
grant select on public.stages to authenticated;
grant insert (festival_id, name, description, zone_id) on public.stages to authenticated;
grant update (name, description, zone_id, archived_at) on public.stages to authenticated;

create policy stages_select_members on public.stages for select to authenticated
  using ((select private.is_festival_member(festival_id)) or (select private.is_platform_admin()));
create policy stages_insert_organizers on public.stages for insert to authenticated
  with check ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));
create policy stages_update_organizers on public.stages for update to authenticated
  using ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])))
  with check ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

-- ---------------------------------------------------------------------------
-- Artists (ART-01): profiles are separate from auth accounts.
-- ---------------------------------------------------------------------------
create table public.artists (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  bio text check (bio is null or char_length(bio) <= 5000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create trigger artists_set_updated_at before update on public.artists
  for each row execute function private.set_updated_at();

create type public.assignment_status as enum ('ACTIVE', 'REVOKED');

create table public.festival_artists (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  artist_id uuid not null references public.artists (id) on delete restrict,
  status public.assignment_status not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint festival_artists_uq unique (festival_id, artist_id)
);
create index festival_artists_artist_idx on public.festival_artists (artist_id);
create trigger festival_artists_set_updated_at before update on public.festival_artists
  for each row execute function private.set_updated_at();

-- Links a user account to an artist profile (an account may manage an artist).
create table public.artist_accounts (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references public.artists (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status public.assignment_status not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint artist_accounts_uq unique (artist_id, user_id)
);
create index artist_accounts_user_idx on public.artist_accounts (user_id) where status = 'ACTIVE';
create trigger artist_accounts_set_updated_at before update on public.artist_accounts
  for each row execute function private.set_updated_at();

alter table public.invitations
  add constraint invitations_artist_fk foreign key (artist_id) references public.artists (id) on delete restrict;

-- Artist ids the caller manages (active account link).
create or replace function private.my_artist_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select artist_id from public.artist_accounts where user_id = (select auth.uid()) and status = 'ACTIVE';
$$;
revoke all on function private.my_artist_ids() from public;
grant execute on function private.my_artist_ids() to authenticated, service_role;

alter table public.artists enable row level security;
alter table public.festival_artists enable row level security;
alter table public.artist_accounts enable row level security;
revoke all on public.artists, public.festival_artists, public.artist_accounts from anon, authenticated;

grant select on public.artists to authenticated;
grant update (name, bio, archived_at) on public.artists to authenticated;
create policy artists_select on public.artists for select to authenticated
  using (
    id in (select private.my_artist_ids())
    or exists (
      select 1 from public.festival_artists fa
      where fa.artist_id = artists.id
        and (select private.has_festival_role(fa.festival_id, array['ORGANIZER']::public.festival_role[]))
    )
    or (select private.is_platform_admin())
  );
create policy artists_update_organizers on public.artists for update to authenticated
  using (exists (
    select 1 from public.festival_artists fa
    where fa.artist_id = artists.id and fa.status = 'ACTIVE'
      and (select private.has_festival_role(fa.festival_id, array['ORGANIZER']::public.festival_role[]))
  ))
  with check (true);

grant select on public.festival_artists to authenticated;
grant update (status) on public.festival_artists to authenticated;
create policy festival_artists_select on public.festival_artists for select to authenticated
  using (
    (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
    or artist_id in (select private.my_artist_ids())
    or (select private.is_platform_admin())
  );
create policy festival_artists_update_organizers on public.festival_artists for update to authenticated
  using ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])))
  with check ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

grant select on public.artist_accounts to authenticated;
create policy artist_accounts_select on public.artist_accounts for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()));

-- Create an artist profile and assign it to a festival atomically (ART-02).
create or replace function public.create_festival_artist(p_festival_id uuid, p_name text, p_bio text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_artist uuid;
begin
  if v_caller is not null and not private.has_festival_role(p_festival_id, array['ORGANIZER']::public.festival_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.artists (name, bio, created_by) values (p_name, p_bio, v_caller) returning id into v_artist;
  insert into public.festival_artists (festival_id, artist_id) values (p_festival_id, v_artist);
  perform private.write_audit(case when v_caller is null then 'operator' else 'user' end, v_caller, p_festival_id,
    'artist.created', 'artist', v_artist::text, null, '{}'::jsonb);
  return v_artist;
end;
$$;
revoke all on function public.create_festival_artist(uuid, text, text) from public, anon;
grant execute on function public.create_festival_artist(uuid, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Performances (FEST-08): the single scheduling implementation.
-- ---------------------------------------------------------------------------
create type public.performance_status as enum ('SCHEDULED', 'CANCELLED');

create table public.performances (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  stage_id uuid not null,
  artist_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.performance_status not null default 'SCHEDULED',
  allow_outside_festival_window boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint performances_time_valid check (ends_at > starts_at and ends_at - starts_at <= interval '24 hours'),
  constraint performances_stage_fk foreign key (festival_id, stage_id) references public.stages (festival_id, id),
  constraint performances_artist_fk foreign key (festival_id, artist_id) references public.festival_artists (festival_id, artist_id),
  constraint performances_no_stage_overlap exclude using gist (
    stage_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'SCHEDULED')
);
create index performances_festival_time_idx on public.performances (festival_id, starts_at);
create index performances_artist_idx on public.performances (artist_id, starts_at);

create trigger performances_set_updated_at before update on public.performances
  for each row execute function private.set_updated_at();

create or replace function private.validate_performance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_f record;
  v_stage_archived timestamptz;
  v_assignment public.assignment_status;
begin
  select starts_at, ends_at into v_f from public.festivals where id = new.festival_id;
  if not new.allow_outside_festival_window and (new.starts_at < v_f.starts_at or new.ends_at > v_f.ends_at) then
    raise exception 'performance must be within the festival window' using errcode = '23514';
  end if;
  select archived_at into v_stage_archived from public.stages where id = new.stage_id;
  if v_stage_archived is not null and new.status = 'SCHEDULED' then
    raise exception 'stage is archived' using errcode = '23514';
  end if;
  select status into v_assignment from public.festival_artists where festival_id = new.festival_id and artist_id = new.artist_id;
  if v_assignment <> 'ACTIVE' and new.status = 'SCHEDULED' then
    raise exception 'artist is not assigned to the festival' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger performances_validate before insert or update on public.performances
  for each row execute function private.validate_performance();

alter table public.performances enable row level security;
revoke all on public.performances from anon, authenticated;
grant select on public.performances to authenticated;
grant insert (festival_id, stage_id, artist_id, starts_at, ends_at, allow_outside_festival_window) on public.performances to authenticated;
grant update (stage_id, starts_at, ends_at, status, allow_outside_festival_window) on public.performances to authenticated;

create policy performances_select on public.performances for select to authenticated
  using (
    (select private.is_festival_member(festival_id))
    or artist_id in (select private.my_artist_ids())
    or (select private.is_platform_admin())
  );
create policy performances_insert_organizers on public.performances for insert to authenticated
  with check ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));
create policy performances_update_organizers on public.performances for update to authenticated
  using ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])))
  with check ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

-- ---------------------------------------------------------------------------
-- Festival lifecycle (FEST-09)
--   DRAFT → PUBLISHED | ARCHIVED
--   PUBLISHED → ACTIVE | DRAFT | ARCHIVED
--   ACTIVE → ENDED
--   ENDED → ARCHIVED
-- ---------------------------------------------------------------------------
create or replace function public.transition_festival_status(
  p_festival_id uuid,
  p_to public.festival_status,
  p_correlation_id text default null
)
returns public.festival_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_from public.festival_status;
begin
  if v_caller is not null
     and not private.has_festival_role(p_festival_id, array['ORGANIZER']::public.festival_role[])
     and not private.is_platform_admin() then
    raise exception 'festival not found' using errcode = 'P0002';
  end if;
  select status into v_from from public.festivals where id = p_festival_id for update;
  if v_from is null then
    raise exception 'festival not found' using errcode = 'P0002';
  end if;
  if not (
    (v_from = 'DRAFT' and p_to in ('PUBLISHED', 'ARCHIVED')) or
    (v_from = 'PUBLISHED' and p_to in ('ACTIVE', 'DRAFT', 'ARCHIVED')) or
    (v_from = 'ACTIVE' and p_to = 'ENDED') or
    (v_from = 'ENDED' and p_to = 'ARCHIVED')
  ) then
    raise exception 'invalid transition % -> %', v_from, p_to using errcode = '22023', hint = 'INVALID_TRANSITION';
  end if;
  update public.festivals
    set status = p_to, archived_at = case when p_to = 'ARCHIVED' then now() else null end
    where id = p_festival_id;
  perform private.write_audit(case when v_caller is null then 'operator' else 'user' end, v_caller, p_festival_id,
    'festival.status_changed', 'festival', p_festival_id::text, p_correlation_id,
    jsonb_build_object('from', v_from, 'to', p_to));
  return p_to;
end;
$$;
revoke all on function public.transition_festival_status(uuid, public.festival_status, text) from public, anon;
grant execute on function public.transition_festival_status(uuid, public.festival_status, text) to authenticated, service_role;

-- Effective upload window used by uploads and photo validation (FEST-03).
create or replace function public.festival_upload_window(p_festival_id uuid, p_grace interval default interval '72 hours')
returns table (opens_at timestamptz, closes_at timestamptz, status public.festival_status, timezone text,
               starts_at timestamptz, ends_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select coalesce(f.upload_opens_at, f.starts_at), coalesce(f.upload_closes_at, f.ends_at + p_grace),
         f.status, f.timezone, f.starts_at, f.ends_at
  from public.festivals f where f.id = p_festival_id;
$$;
revoke all on function public.festival_upload_window(uuid, interval) from public, anon, authenticated;
grant execute on function public.festival_upload_window(uuid, interval) to service_role;
