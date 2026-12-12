-- PHOTO-01..13, FACE-03..11, ART-04..09 — Photos, processing results, moderation,
-- sharing, face search (feature-flagged), artist associations/favorites/publications.
-- Owner: Developer 1. ADR-007 explains the consolidated model.

create type public.photo_processing_status as enum
  ('AWAITING_UPLOAD', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'UPLOAD_MISSING');
create type public.photo_moderation_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'PENDING_REVIEW', 'HIDDEN');
create type public.face_index_status as enum ('NOT_REQUESTED', 'DISABLED', 'PENDING', 'INDEXED', 'FAILED', 'DELETED');
create type public.upload_session_status as enum ('OPEN', 'COMPLETED', 'EXPIRED');

-- ---------------------------------------------------------------------------
-- Upload sessions (PHOTO-02). Owner is exactly one of user / guest session.
-- ---------------------------------------------------------------------------
create table public.upload_sessions (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  uploader_user_id uuid references public.profiles (id) on delete set null,
  guest_session_id uuid references public.guest_sessions (id) on delete set null,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  status public.upload_session_status not null default 'OPEN',
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint upload_sessions_festival_id_uq unique (festival_id, id),
  constraint upload_sessions_owner check (num_nonnulls(uploader_user_id, guest_session_id) <= 1)
);
create unique index upload_sessions_user_idem_uidx on public.upload_sessions (festival_id, uploader_user_id, idempotency_key)
  where uploader_user_id is not null;
create unique index upload_sessions_guest_idem_uidx on public.upload_sessions (festival_id, guest_session_id, idempotency_key)
  where guest_session_id is not null;

-- ---------------------------------------------------------------------------
-- Photos (PHOTO-01). Metadata merged in (ADR-007). GPS is stored only internally
-- and never granted to client roles.
-- ---------------------------------------------------------------------------
create table public.photos (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  upload_session_id uuid not null,
  uploader_user_id uuid references public.profiles (id) on delete set null,
  guest_session_id uuid references public.guest_sessions (id) on delete set null,
  storage_key text not null unique,
  declared_content_type text not null check (declared_content_type in ('image/jpeg', 'image/png', 'image/webp')),
  declared_size_bytes bigint not null check (declared_size_bytes > 0),
  size_bytes bigint check (size_bytes is null or size_bytes > 0),
  content_hash text check (content_hash is null or char_length(content_hash) = 64),
  format text check (format is null or format in ('jpeg', 'png', 'webp')),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  orientation smallint check (orientation is null or orientation between 1 and 8),
  capture_time_kind text check (capture_time_kind is null or capture_time_kind in ('exact', 'local', 'missing', 'invalid')),
  captured_at timestamptz,
  capture_local_time text check (capture_local_time is null or char_length(capture_local_time) <= 32),
  gps extensions.geometry(Point, 4326),
  processing_status public.photo_processing_status not null default 'AWAITING_UPLOAD',
  processing_stage text,
  processing_attempts integer not null default 0,
  last_error_code text,
  moderation_status public.photo_moderation_status not null default 'PENDING',
  face_index_status public.face_index_status not null default 'NOT_REQUESTED',
  reason_codes text[] not null default '{}',
  duplicate_of uuid references public.photos (id) on delete set null,
  terms_version text not null check (char_length(terms_version) between 1 and 32),
  allow_artist_publication boolean not null default false,
  uploaded_at timestamptz,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint photos_festival_id_uq unique (festival_id, id),
  constraint photos_session_fk foreign key (festival_id, upload_session_id) references public.upload_sessions (festival_id, id),
  constraint photos_owner check (num_nonnulls(uploader_user_id, guest_session_id) <= 1)
);
create index photos_festival_moderation_idx on public.photos (festival_id, moderation_status, created_at desc, id desc)
  where deleted_at is null;
create index photos_festival_hash_idx on public.photos (festival_id, content_hash) where content_hash is not null and deleted_at is null;
create index photos_uploader_idx on public.photos (uploader_user_id, created_at desc) where uploader_user_id is not null;
create index photos_guest_idx on public.photos (guest_session_id, created_at desc) where guest_session_id is not null;
create index photos_processing_idx on public.photos (processing_status, updated_at) where processing_status in ('QUEUED', 'PROCESSING');
create index photos_gps_gix on public.photos using gist (gps) where gps is not null;
create index photos_festival_captured_idx on public.photos (festival_id, captured_at) where captured_at is not null;

create trigger photos_set_updated_at before update on public.photos
  for each row execute function private.set_updated_at();

-- Derivatives (PHOTO-09): metadata-stripped, never GPS.
create type public.photo_asset_kind as enum ('THUMBNAIL', 'PREVIEW', 'DISPLAY');
create table public.photo_assets (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null,
  festival_id uuid not null,
  kind public.photo_asset_kind not null,
  storage_key text not null unique,
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now(),
  constraint photo_assets_photo_fk foreign key (festival_id, photo_id) references public.photos (festival_id, id) on delete cascade,
  constraint photo_assets_uq unique (photo_id, kind)
);

-- Persisted check results (PHOTO-05..08). One row per check, upserted.
create table public.photo_validation_results (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null,
  festival_id uuid not null,
  check_type text not null check (check_type in ('FILE', 'DUPLICATE', 'LOCATION', 'TIMESTAMP', 'AI_MODERATION', 'AI_CONTENT')),
  outcome text not null check (outcome in ('PASS', 'FAIL', 'REVIEW', 'UNKNOWN')),
  reason_code text,
  details jsonb not null default '{}'::jsonb check (pg_column_size(details) <= 8192),
  provider text,
  model_version text,
  duration_ms integer,
  created_at timestamptz not null default now(),
  constraint photo_validation_results_photo_fk foreign key (festival_id, photo_id) references public.photos (festival_id, id) on delete cascade,
  constraint photo_validation_results_uq unique (photo_id, check_type)
);

-- Moderation history (PHOTO-13): append-only.
create table public.photo_moderation_events (
  id bigint generated always as identity primary key,
  photo_id uuid not null,
  festival_id uuid not null,
  actor_type text not null check (actor_type in ('user', 'system')),
  actor_user_id uuid references public.profiles (id) on delete set null,
  from_status public.photo_moderation_status not null,
  to_status public.photo_moderation_status not null,
  reason text check (reason is null or char_length(reason) <= 1000),
  created_at timestamptz not null default now(),
  constraint photo_moderation_events_photo_fk foreign key (festival_id, photo_id) references public.photos (festival_id, id) on delete cascade
);
create index photo_moderation_events_photo_idx on public.photo_moderation_events (photo_id, id desc);
create index photo_moderation_events_festival_idx on public.photo_moderation_events (festival_id, created_at desc);
create trigger photo_moderation_events_append_only before update or delete on public.photo_moderation_events
  for each row execute function private.reject_audit_mutation();

-- Share links (FACE-10): hashed, revocable, time-limited.
create table public.photo_share_links (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null,
  festival_id uuid not null,
  token_hash text not null unique check (char_length(token_hash) = 64),
  created_by_user_id uuid references public.profiles (id) on delete cascade,
  created_by_guest_session_id uuid references public.guest_sessions (id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint photo_share_links_photo_fk foreign key (festival_id, photo_id) references public.photos (festival_id, id) on delete cascade,
  constraint photo_share_links_owner check (num_nonnulls(created_by_user_id, created_by_guest_session_id) = 1)
);

-- Organizer moderation decision (PHOTO-13). Records actor, reason, previous and new state.
create or replace function public.moderate_photo(
  p_photo_id uuid,
  p_to public.photo_moderation_status,
  p_reason text,
  p_correlation_id text default null
)
returns public.photo_moderation_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_photo record;
begin
  select id, festival_id, moderation_status, processing_status into v_photo
    from public.photos where id = p_photo_id and deleted_at is null for update;
  if v_photo.id is null
     or (v_caller is not null and not private.has_festival_role(v_photo.festival_id, array['ORGANIZER']::public.festival_role[])) then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  if p_to not in ('APPROVED', 'REJECTED', 'HIDDEN') then
    raise exception 'invalid moderation target' using errcode = '22023';
  end if;
  if v_photo.processing_status <> 'COMPLETED' then
    raise exception 'photo is still processing' using errcode = '22023', hint = 'PHOTO_NOT_PROCESSED';
  end if;
  if v_photo.moderation_status = p_to then
    return p_to;
  end if;
  update public.photos set moderation_status = p_to where id = p_photo_id;
  insert into public.photo_moderation_events (photo_id, festival_id, actor_type, actor_user_id, from_status, to_status, reason)
  values (p_photo_id, v_photo.festival_id, case when v_caller is null then 'system' else 'user' end, v_caller,
          v_photo.moderation_status, p_to, p_reason);
  perform private.write_audit(case when v_caller is null then 'system' else 'user' end, v_caller, v_photo.festival_id,
    'photo.moderated', 'photo', p_photo_id::text, p_correlation_id,
    jsonb_build_object('from', v_photo.moderation_status, 'to', p_to));
  return p_to;
end;
$$;
revoke all on function public.moderate_photo(uuid, public.photo_moderation_status, text, text) from public, anon;
grant execute on function public.moderate_photo(uuid, public.photo_moderation_status, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Face search (FACE-03..11). Feature-flagged. No embeddings stored when a
-- managed provider is used; only provider references.
-- ---------------------------------------------------------------------------
create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  user_id uuid references public.profiles (id) on delete cascade,
  guest_session_id uuid references public.guest_sessions (id) on delete cascade,
  purpose text not null check (purpose in ('FACE_SEARCH')),
  consent_version text not null check (char_length(consent_version) between 1 and 32),
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  constraint consent_records_subject check (num_nonnulls(user_id, guest_session_id) = 1)
);

create type public.face_search_status as enum
  ('AWAITING_SELFIE', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED', 'DELETED');

create table public.face_search_sessions (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null references public.festivals (id) on delete restrict,
  user_id uuid references public.profiles (id) on delete cascade,
  guest_session_id uuid references public.guest_sessions (id) on delete cascade,
  consent_record_id uuid not null references public.consent_records (id) on delete restrict,
  status public.face_search_status not null default 'AWAITING_SELFIE',
  selfie_storage_key text unique,
  selfie_deleted_at timestamptz,
  failure_reason text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint face_search_sessions_festival_id_uq unique (festival_id, id),
  constraint face_search_sessions_owner check (num_nonnulls(user_id, guest_session_id) = 1)
);
create index face_search_sessions_expiry_idx on public.face_search_sessions (expires_at) where status not in ('DELETED', 'EXPIRED');
create trigger face_search_sessions_set_updated_at before update on public.face_search_sessions
  for each row execute function private.set_updated_at();

create table public.face_search_results (
  search_id uuid not null,
  festival_id uuid not null,
  photo_id uuid not null,
  similarity numeric(5, 4) not null check (similarity between 0 and 1),
  created_at timestamptz not null default now(),
  primary key (search_id, photo_id),
  constraint face_search_results_search_fk foreign key (festival_id, search_id) references public.face_search_sessions (festival_id, id) on delete cascade,
  constraint face_search_results_photo_fk foreign key (festival_id, photo_id) references public.photos (festival_id, id) on delete cascade
);

create table public.face_index_entries (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null,
  photo_id uuid not null,
  provider text not null,
  provider_collection text not null,
  provider_face_ref text not null,
  model_version text,
  quality numeric(5, 4),
  status text not null default 'INDEXED' check (status in ('INDEXED', 'DELETION_PENDING', 'DELETED')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint face_index_entries_photo_fk foreign key (festival_id, photo_id) references public.photos (festival_id, id) on delete cascade,
  constraint face_index_entries_ref_uq unique (provider, provider_collection, provider_face_ref)
);
create index face_index_entries_photo_idx on public.face_index_entries (photo_id);
create index face_index_entries_pending_idx on public.face_index_entries (status) where status = 'DELETION_PENDING';

-- ---------------------------------------------------------------------------
-- Artist media (ART-04..08)
-- ---------------------------------------------------------------------------
create table public.artist_photo_associations (
  id uuid primary key default gen_random_uuid(),
  festival_id uuid not null,
  performance_id uuid not null references public.performances (id) on delete cascade,
  artist_id uuid not null references public.artists (id) on delete cascade,
  photo_id uuid not null,
  stage_match boolean not null,
  time_match boolean not null,
  confidence text not null check (confidence in ('HIGH', 'LOW')),
  created_at timestamptz not null default now(),
  constraint artist_photo_associations_photo_fk foreign key (festival_id, photo_id) references public.photos (festival_id, id) on delete cascade,
  constraint artist_photo_associations_uq unique (performance_id, photo_id)
);
create index artist_photo_associations_artist_idx on public.artist_photo_associations (artist_id, festival_id, created_at desc);
create index artist_photo_associations_photo_idx on public.artist_photo_associations (photo_id);

create table public.artist_photo_favorites (
  artist_id uuid not null references public.artists (id) on delete cascade,
  photo_id uuid not null references public.photos (id) on delete cascade,
  festival_id uuid not null references public.festivals (id) on delete restrict,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (artist_id, photo_id)
);

create table public.photo_publications (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos (id) on delete cascade,
  festival_id uuid not null references public.festivals (id) on delete restrict,
  artist_id uuid not null references public.artists (id) on delete cascade,
  status text not null default 'PUBLISHED' check (status in ('PUBLISHED', 'REVOKED')),
  published_by uuid references public.profiles (id) on delete set null,
  published_at timestamptz not null default now(),
  revoked_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  constraint photo_publications_revoked_consistent check ((status = 'REVOKED') = (revoked_at is not null))
);
create unique index photo_publications_active_uidx on public.photo_publications (artist_id, photo_id) where status = 'PUBLISHED';

-- ---------------------------------------------------------------------------
-- RLS. Workers and guest flows use the service role; client roles only read.
-- GPS, storage keys and guest ids are never granted to client roles.
-- ---------------------------------------------------------------------------
alter table public.upload_sessions enable row level security;
alter table public.photos enable row level security;
alter table public.photo_assets enable row level security;
alter table public.photo_validation_results enable row level security;
alter table public.photo_moderation_events enable row level security;
alter table public.photo_share_links enable row level security;
alter table public.consent_records enable row level security;
alter table public.face_search_sessions enable row level security;
alter table public.face_search_results enable row level security;
alter table public.face_index_entries enable row level security;
alter table public.artist_photo_associations enable row level security;
alter table public.artist_photo_favorites enable row level security;
alter table public.photo_publications enable row level security;

revoke all on public.upload_sessions, public.photos, public.photo_assets, public.photo_validation_results,
  public.photo_moderation_events, public.photo_share_links, public.consent_records, public.face_search_sessions,
  public.face_search_results, public.face_index_entries, public.artist_photo_associations,
  public.artist_photo_favorites, public.photo_publications from anon, authenticated;

grant select (id, festival_id, uploader_user_id, format, width, height, captured_at, capture_time_kind,
              processing_status, processing_stage, moderation_status, face_index_status, reason_codes,
              allow_artist_publication, uploaded_at, processed_at, created_at, updated_at, deleted_at)
  on public.photos to authenticated;

create policy photos_select on public.photos for select to authenticated
  using (
    deleted_at is null and (
      uploader_user_id = (select auth.uid())
      or (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
      or (
        moderation_status = 'APPROVED'
        and exists (
          select 1 from public.artist_photo_associations a
          where a.photo_id = photos.id and a.artist_id in (select private.my_artist_ids())
        )
      )
    )
  );

grant select on public.photo_moderation_events to authenticated;
create policy photo_moderation_events_select on public.photo_moderation_events for select to authenticated
  using ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

grant select (photo_id, festival_id, check_type, outcome, reason_code, provider, model_version, duration_ms, created_at)
  on public.photo_validation_results to authenticated;
create policy photo_validation_results_select on public.photo_validation_results for select to authenticated
  using ((select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[])));

grant select on public.artist_photo_associations to authenticated;
create policy artist_photo_associations_select on public.artist_photo_associations for select to authenticated
  using (
    artist_id in (select private.my_artist_ids())
    or (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
  );

grant select, insert, delete on public.artist_photo_favorites to authenticated;
create policy artist_photo_favorites_select on public.artist_photo_favorites for select to authenticated
  using (artist_id in (select private.my_artist_ids()));
create policy artist_photo_favorites_insert on public.artist_photo_favorites for insert to authenticated
  with check (
    artist_id in (select private.my_artist_ids())
    and exists (
      select 1 from public.artist_photo_associations a
      join public.photos p on p.id = a.photo_id
      where a.photo_id = artist_photo_favorites.photo_id and a.artist_id = artist_photo_favorites.artist_id
        and p.moderation_status = 'APPROVED' and p.deleted_at is null
    )
  );
create policy artist_photo_favorites_delete on public.artist_photo_favorites for delete to authenticated
  using (artist_id in (select private.my_artist_ids()));

grant select on public.photo_publications to authenticated;
create policy photo_publications_select on public.photo_publications for select to authenticated
  using (
    artist_id in (select private.my_artist_ids())
    or (select private.has_festival_role(festival_id, array['ORGANIZER']::public.festival_role[]))
  );

-- face_* tables, consent, upload sessions, share links: server-only (no client policies).
