-- CORE-03 / AUTH-03 / FEST-01 — Identity, festivals, festival-scoped memberships, audit log.
-- Owner: Developer 1.
--
-- Authorization model (see docs/SECURITY.md, ADR-002):
--   * Roles are festival-scoped (festival_memberships). There is no global role on profiles.
--   * profiles.is_platform_admin is a narrowly-scoped super-admin flag that can only be set
--     from the database (service role / SQL). Authenticated users can never change it.
--   * Festivals are created only through private.create_festival_with_organizer(), called by
--     a platform admin (via API) or by an operator directly in SQL.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.festival_role as enum ('ORGANIZER', 'ARTIST', 'BRAND', 'FAN');
create type public.festival_status as enum ('DRAFT', 'PUBLISHED', 'ACTIVE', 'ENDED', 'ARCHIVED');
create type public.membership_status as enum ('ACTIVE', 'REVOKED');

-- ---------------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: 1:1 with auth.users. Holds no authorization roles except the
-- DB-managed platform admin flag.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 120),
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.profiles.is_platform_admin is
  'Super admin flag. Set ONLY from the database (service role / SQL). Never writable through the API.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Create a profile automatically for every new auth user.
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- festivals
-- ---------------------------------------------------------------------------
create table public.festivals (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 200),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 80),
  description text check (description is null or char_length(description) <= 5000),
  -- IANA timezone identifier, validated by trigger (CHECK cannot query pg_timezone_names).
  timezone text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- Optional upload window; when null the festival window applies (FEST-03).
  upload_opens_at timestamptz,
  upload_closes_at timestamptz,
  status public.festival_status not null default 'DRAFT',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint festivals_window_valid check (ends_at > starts_at),
  constraint festivals_upload_window_valid check (
    upload_opens_at is null or upload_closes_at is null or upload_closes_at > upload_opens_at
  ),
  constraint festivals_archived_consistent check ((status = 'ARCHIVED') = (archived_at is not null))
);

create index festivals_status_idx on public.festivals (status);

create or replace function private.validate_festival()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'invalid IANA timezone: %', new.timezone using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
      raise exception 'immutable festival columns cannot be changed' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger festivals_validate
  before insert or update on public.festivals
  for each row execute function private.validate_festival();

create trigger festivals_set_updated_at
  before update on public.festivals
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- festival_memberships: festival-scoped roles. A user can hold several roles in
-- one festival (one row per role) and different roles across festivals.
-- ---------------------------------------------------------------------------
create table public.festival_memberships (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.festival_role not null,
  status public.membership_status not null default 'ACTIVE',
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint festival_memberships_unique unique (festival_id, user_id, role),
  constraint festival_memberships_revoked_consistent check ((status = 'REVOKED') = (revoked_at is not null))
);

-- Lookup path used by every RLS check: "does user X hold an active role in festival Y?"
create index festival_memberships_user_active_idx
  on public.festival_memberships (user_id, festival_id, role)
  where status = 'ACTIVE';
create index festival_memberships_festival_idx on public.festival_memberships (festival_id, role, status);

create trigger festival_memberships_set_updated_at
  before update on public.festival_memberships
  for each row execute function private.set_updated_at();

-- A festival must always keep at least one active organizer.
create or replace function private.protect_last_organizer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'ORGANIZER' and old.status = 'ACTIVE'
     and (tg_op = 'DELETE' or new.status <> 'ACTIVE' or new.role <> 'ORGANIZER') then
    if not exists (
      select 1 from public.festival_memberships m
      where m.festival_id = old.festival_id and m.role = 'ORGANIZER' and m.status = 'ACTIVE' and m.id <> old.id
    ) then
      raise exception 'a festival must keep at least one active organizer' using errcode = '23514';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger festival_memberships_protect_last_organizer
  before update or delete on public.festival_memberships
  for each row execute function private.protect_last_organizer();

-- ---------------------------------------------------------------------------
-- audit_logs (QA-08): append-only. No raw photos, embeddings, secrets or tokens.
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_type text not null check (actor_type in ('user', 'guest', 'system', 'operator')),
  actor_user_id uuid references public.profiles (id) on delete set null,
  festival_id uuid references public.festivals (id) on delete restrict,
  action text not null check (action ~ '^[a-z_]+\.[a-z_.]+$'),
  resource_type text not null check (char_length(resource_type) between 1 and 64),
  resource_id text check (resource_id is null or char_length(resource_id) <= 128),
  correlation_id text check (correlation_id is null or char_length(correlation_id) <= 128),
  metadata jsonb not null default '{}'::jsonb check (pg_column_size(metadata) <= 4096)
);

create index audit_logs_festival_time_idx on public.audit_logs (festival_id, occurred_at desc, id desc);

create or replace function private.reject_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end;
$$;

create trigger audit_logs_append_only
  before update or delete on public.audit_logs
  for each row execute function private.reject_audit_mutation();

create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function private.reject_audit_mutation();

-- ---------------------------------------------------------------------------
-- RLS helper functions. SECURITY DEFINER so they can read memberships without
-- recursive RLS evaluation; they only ever answer about auth.uid().
-- ---------------------------------------------------------------------------
create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_platform_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

create or replace function private.has_festival_role(p_festival_id uuid, p_roles public.festival_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.festival_memberships m
    where m.festival_id = p_festival_id
      and m.user_id = (select auth.uid())
      and m.status = 'ACTIVE'
      and m.role = any (p_roles)
  );
$$;

create or replace function private.is_festival_member(p_festival_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_festival_role(p_festival_id, enum_range(null::public.festival_role));
$$;

revoke all on function private.is_platform_admin() from public;
revoke all on function private.has_festival_role(uuid, public.festival_role[]) from public;
revoke all on function private.is_festival_member(uuid) from public;
grant execute on function private.is_platform_admin() to authenticated, service_role;
grant execute on function private.has_festival_role(uuid, public.festival_role[]) to authenticated, service_role;
grant execute on function private.is_festival_member(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Audit writer (used by SECURITY DEFINER workflows and the service role).
-- ---------------------------------------------------------------------------
create or replace function private.write_audit(
  p_actor_type text,
  p_actor_user_id uuid,
  p_festival_id uuid,
  p_action text,
  p_resource_type text,
  p_resource_id text,
  p_correlation_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs
    (actor_type, actor_user_id, festival_id, action, resource_type, resource_id, correlation_id, metadata)
  values
    (p_actor_type, p_actor_user_id, p_festival_id, p_action, p_resource_type, p_resource_id, p_correlation_id, p_metadata);
$$;

revoke all on function private.write_audit(text, uuid, uuid, text, text, text, text, jsonb) from public;
grant execute on function private.write_audit(text, uuid, uuid, text, text, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Trusted festival creation (ADR-002). Creates the festival and its first
-- ORGANIZER atomically. Callable by a platform admin (API) or an operator (SQL).
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_festival(
  p_name text,
  p_slug text,
  p_timezone text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_organizer_user_id uuid,
  p_description text default null,
  p_correlation_id text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_festival_id uuid;
begin
  -- Operators (postgres/service_role, no JWT user) or platform admins only.
  if v_caller is not null and not private.is_platform_admin() then
    raise exception 'only platform admins can create festivals' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_organizer_user_id) then
    raise exception 'organizer user does not exist' using errcode = '23503';
  end if;

  insert into public.festivals (name, slug, description, timezone, starts_at, ends_at, created_by)
  values (p_name, p_slug, p_description, p_timezone, p_starts_at, p_ends_at, coalesce(v_caller, p_organizer_user_id))
  returning id into v_festival_id;

  insert into public.festival_memberships (festival_id, user_id, role, granted_by)
  values (v_festival_id, p_organizer_user_id, 'ORGANIZER', v_caller);

  perform private.write_audit(
    case when v_caller is null then 'operator' else 'user' end,
    v_caller, v_festival_id, 'festival.created', 'festival', v_festival_id::text, p_correlation_id,
    jsonb_build_object('organizer_user_id', p_organizer_user_id)
  );
  return v_festival_id;
end;
$$;

revoke all on function public.admin_create_festival(text, text, text, timestamptz, timestamptz, uuid, text, text) from public, anon;
grant execute on function public.admin_create_festival(text, text, text, timestamptz, timestamptz, uuid, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Public festival read model (FEST-05): only approved public fields, only for
-- PUBLISHED/ACTIVE/ENDED festivals. anon has no direct access to festivals.
-- ---------------------------------------------------------------------------
create or replace function public.get_public_festival(p_slug text)
returns table (
  id uuid,
  name text,
  slug text,
  description text,
  timezone text,
  starts_at timestamptz,
  ends_at timestamptz,
  status public.festival_status
)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id, f.name, f.slug, f.description, f.timezone, f.starts_at, f.ends_at, f.status
  from public.festivals f
  where f.slug = p_slug and f.status in ('PUBLISHED', 'ACTIVE', 'ENDED');
$$;

revoke all on function public.get_public_festival(text) from public;
grant execute on function public.get_public_festival(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.festivals enable row level security;
alter table public.festival_memberships enable row level security;
alter table public.audit_logs enable row level security;

-- Table privileges: start from nothing, grant the minimum.
revoke all on public.profiles, public.festivals, public.festival_memberships, public.audit_logs from anon, authenticated;

-- profiles: a user reads/updates only their own row and only display_name.
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_platform_admin()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- festivals: members read their festivals; organizers update theirs (non-lifecycle columns);
-- creation only via admin_create_festival(); no deletes.
grant select on public.festivals to authenticated;
grant update (name, description, timezone, starts_at, ends_at, upload_opens_at, upload_closes_at)
  on public.festivals to authenticated;

create policy festivals_select_members on public.festivals
  for select to authenticated
  using ((select private.is_festival_member(id)) or (select private.is_platform_admin()));

create policy festivals_update_organizers on public.festivals
  for update to authenticated
  using ((select private.has_festival_role(id, array['ORGANIZER']::public.festival_role[])))
  with check ((select private.has_festival_role(id, array['ORGANIZER']::public.festival_role[])));

-- festival_memberships: users see their own memberships; organizers see and manage their festival's.
grant select on public.festival_memberships to authenticated;

create policy memberships_select on public.festival_memberships
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
    or (select private.is_platform_admin())
  );
-- Membership writes go through invitation/revocation workflows (AUTH-05) executed on trusted
-- server paths, so there is intentionally no INSERT/UPDATE/DELETE policy for authenticated.

-- audit_logs: organizers read their festival's events; nobody writes directly.
grant select on public.audit_logs to authenticated;

create policy audit_logs_select_organizers on public.audit_logs
  for select to authenticated
  using (
    (festival_id is not null and (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])))
    or (select private.is_platform_admin())
  );
