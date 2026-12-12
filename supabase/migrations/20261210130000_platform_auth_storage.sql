-- CORE-05 / AUTH-04 / AUTH-05 / QA-01 — Guest sessions, generic invitations,
-- distributed rate limiting and private storage buckets.
-- Owner: Developer 1 (invitations are shared with Developer 2 for brand members).

-- ---------------------------------------------------------------------------
-- Guest sessions (AUTH-04). Only an HMAC-SHA256 of the token is stored.
-- Accessed exclusively by the server through the service role.
-- ---------------------------------------------------------------------------
create table public.guest_sessions (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  token_hash text not null unique check (char_length(token_hash) = 64),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  constraint guest_sessions_expiry_valid check (expires_at > created_at)
);
create index guest_sessions_festival_idx on public.guest_sessions (festival_id, expires_at);

alter table public.guest_sessions enable row level security;
revoke all on public.guest_sessions from anon, authenticated;
-- No policies: guests never query the database directly.

-- ---------------------------------------------------------------------------
-- Invitations (AUTH-05, BRAND-07). One table for festival roles and brand members.
-- Only a SHA-256 of the token is stored; tokens are bound to an email address.
-- artist_id / brand_id foreign keys are added by the artists / brands migrations.
-- ---------------------------------------------------------------------------
create type public.invitation_kind as enum ('FESTIVAL_ROLE', 'BRAND_MEMBER');

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  kind public.invitation_kind not null,
  festival_id uuid references public.festivals (id) on delete restrict,
  role public.festival_role,
  artist_id uuid,
  brand_id uuid,
  brand_role text check (brand_role is null or brand_role in ('OWNER', 'MANAGER', 'STAFF')),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 320),
  token_hash text not null unique check (char_length(token_hash) = 64),
  invited_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invitations_kind_shape check (
    (kind = 'FESTIVAL_ROLE' and festival_id is not null and role is not null and role <> 'FAN'
       and brand_role is null
       and (artist_id is null or role = 'ARTIST')
       and (brand_id is null or role = 'BRAND'))
    or
    (kind = 'BRAND_MEMBER' and brand_id is not null and brand_role is not null and role is null and artist_id is null)
  ),
  constraint invitations_single_outcome check (not (accepted_at is not null and revoked_at is not null))
);

-- At most one pending invitation per target.
create unique index invitations_pending_festival_uidx
  on public.invitations (festival_id, email, role)
  where kind = 'FESTIVAL_ROLE' and accepted_at is null and revoked_at is null;
create unique index invitations_pending_brand_uidx
  on public.invitations (brand_id, email)
  where kind = 'BRAND_MEMBER' and accepted_at is null and revoked_at is null;

alter table public.invitations enable row level security;
revoke all on public.invitations from anon, authenticated;
grant select (id, kind, festival_id, role, artist_id, brand_id, brand_role, email, invited_by, expires_at,
              accepted_at, accepted_by, revoked_at, created_at)
  on public.invitations to authenticated;

create policy invitations_select_organizers on public.invitations
  for select to authenticated
  using (
    festival_id is not null
    and (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
  );

-- ---------------------------------------------------------------------------
-- Distributed rate limiting (QA-01): fixed windows in Postgres, safe for
-- serverless. Keys never contain raw IPs or tokens (callers hash them).
-- ---------------------------------------------------------------------------
create table private.rate_limit_counters (
  bucket_key text not null check (char_length(bucket_key) <= 200),
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket_key, window_start)
);

create or replace function public.rate_limit_hit(p_key text, p_window_seconds integer, p_max integer)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  if p_window_seconds < 1 or p_max < 1 then
    raise exception 'invalid rate limit configuration' using errcode = '22023';
  end if;
  insert into private.rate_limit_counters as c (bucket_key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (bucket_key, window_start) do update set hits = c.hits + 1
  returning c.hits into v_hits;

  allowed := v_hits <= p_max;
  remaining := greatest(p_max - v_hits, 0);
  retry_after_seconds := case when allowed then 0
    else ceil(extract(epoch from (v_window + make_interval(secs => p_window_seconds) - now())))::integer end;
  return next;
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

create or replace function public.rate_limit_cleanup(p_older_than interval default interval '1 day')
returns integer
language sql
security definer
set search_path = ''
as $$
  with deleted as (
    delete from private.rate_limit_counters where window_start < now() - p_older_than returning 1
  )
  select count(*)::integer from deleted;
$$;
revoke all on function public.rate_limit_cleanup(interval) from public, anon, authenticated;
grant execute on function public.rate_limit_cleanup(interval) to service_role;

-- ---------------------------------------------------------------------------
-- Private storage buckets (CORE-05). No storage.objects policies are created
-- for anon/authenticated: clients only use short-lived signed URLs issued by
-- the API after authorization; the server uses the service role.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('festival-photos-original', 'festival-photos-original', false, 26214400,
     array['image/jpeg', 'image/png', 'image/webp']),
  ('festival-photos-derived', 'festival-photos-derived', false, 10485760, array['image/webp', 'image/jpeg']),
  ('selfies-temp', 'selfies-temp', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('artist-assets', 'artist-assets', false, 26214400, array['image/jpeg', 'image/png', 'image/webp']),
  ('challenge-submissions', 'challenge-submissions', false, 26214400,
     array['image/jpeg', 'image/png', 'image/webp']),
  ('brand-assets', 'brand-assets', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('exports', 'exports', false, 524288000, array['text/csv', 'application/zip'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
