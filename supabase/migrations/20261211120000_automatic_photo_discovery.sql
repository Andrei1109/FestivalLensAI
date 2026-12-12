create extension if not exists vector with schema extensions;

alter table public.photos add column face_search_eligible boolean not null default false;
alter table public.face_index_entries add column embedding extensions.vector(128);
create index face_index_entries_lookup_idx on public.face_index_entries (festival_id, provider, model_version)
  where status = 'INDEXED';
alter table public.face_search_sessions add column selfie_expires_at timestamptz;

create function public.create_face_search(
  p_id uuid, p_festival uuid, p_owner uuid, p_guest boolean,
  p_version text, p_expires timestamptz, p_selfie_expires timestamptz
) returns void language plpgsql set search_path = '' as $$
declare v_consent uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 0));
  if exists (select 1 from public.face_search_sessions where id = p_id) then return; end if;
  insert into public.consent_records (festival_id, user_id, guest_session_id, purpose, consent_version)
  values (p_festival, case when not p_guest then p_owner end,
    case when p_guest then p_owner end, 'FACE_SEARCH', p_version) returning id into v_consent;
  insert into public.face_search_sessions (
    id, festival_id, user_id, guest_session_id, consent_record_id, expires_at, selfie_expires_at, selfie_storage_key
  ) values (p_id, p_festival, case when not p_guest then p_owner end, case when p_guest then p_owner end,
    v_consent, p_expires, p_selfie_expires, 'festivals/' || p_festival || '/searches/' || p_id || '/selfie');
end;
$$;

create function public.complete_face_search(
  p_id uuid, p_embedding extensions.vector, p_provider text, p_model text, p_threshold double precision
) returns void language plpgsql set search_path = '' as $$
declare s public.face_search_sessions;
begin
  select * into s from public.face_search_sessions where id = p_id for update;
  if not found or s.status <> 'PROCESSING' or s.expires_at <= now() or s.selfie_expires_at <= now()
    or not exists (select 1 from public.consent_records where id = s.consent_record_id and withdrawn_at is null)
  then return; end if;

  insert into public.face_search_results (search_id, festival_id, photo_id, similarity)
  select s.id, s.festival_id, e.photo_id,
    greatest(0, least(1, max(1 - (e.embedding operator(extensions.<=>) p_embedding))))
  from public.face_index_entries e join public.photos p on p.id = e.photo_id and p.festival_id = e.festival_id
  where e.festival_id = s.festival_id and e.provider = p_provider and e.model_version = p_model
    and e.status = 'INDEXED' and e.embedding is not null
    and p.face_search_eligible and p.moderation_status = 'APPROVED' and p.deleted_at is null
    and 1 - (e.embedding operator(extensions.<=>) p_embedding) >= p_threshold
  group by e.photo_id
  on conflict (search_id, photo_id) do update set similarity = excluded.similarity;
  update public.face_search_sessions set status = 'COMPLETED', completed_at = now() where id = s.id;
end;
$$;

revoke all on function public.create_face_search(uuid,uuid,uuid,boolean,text,timestamptz,timestamptz),
  public.complete_face_search(uuid,extensions.vector,text,text,double precision) from public, anon, authenticated;
grant execute on function public.create_face_search(uuid,uuid,uuid,boolean,text,timestamptz,timestamptz),
  public.complete_face_search(uuid,extensions.vector,text,text,double precision) to service_role;

-- The rolling paid-vision budget excludes the separate free moderation operation.
create or replace function public.ai_budget_status(p_festival_id uuid, p_challenge_id uuid)
returns table (festival_requests_24h integer, challenge_requests_24h integer, festival_cost_24h numeric)
language sql stable security definer set search_path = '' as $$
  select count(*)::integer, count(*) filter (where challenge_id = p_challenge_id)::integer,
         coalesce(sum(estimated_cost), 0)
  from public.ai_usage_logs
  where festival_id = p_festival_id and created_at > now() - interval '24 hours'
    and operation = 'VISUAL_VALIDATION' and status <> 'BUDGET_EXCEEDED';
$$;

create function public.replace_photo_face_index(
  p_photo uuid, p_festival uuid, p_provider text, p_model text, p_vectors jsonb
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.photos where id = p_photo and festival_id = p_festival
    and face_search_eligible and moderation_status = 'APPROVED' and deleted_at is null for update;
  if not found then return; end if;
  delete from public.face_index_entries where photo_id = p_photo and festival_id = p_festival;
  insert into public.face_index_entries
    (festival_id, photo_id, provider, provider_collection, provider_face_ref, model_version, embedding)
  select p_festival, p_photo, p_provider, p_festival::text, p_photo::text || ':' || n, p_model,
    (v::text)::extensions.vector
  from pg_catalog.jsonb_array_elements(p_vectors) with ordinality as items(v, n);
  update public.photos set face_index_status = 'INDEXED' where id = p_photo;
end;
$$;
revoke all on function public.replace_photo_face_index(uuid,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.replace_photo_face_index(uuid,uuid,text,text,jsonb) to service_role;

create function private.sync_photo_face_eligibility() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.face_search_eligible and new.moderation_status = 'APPROVED' and new.deleted_at is null then
    new.face_index_status := 'PENDING';
  else
    new.face_index_status := 'DISABLED';
    delete from public.face_index_entries where photo_id = old.id;
    delete from public.face_search_results where photo_id = old.id;
  end if;
  return new;
end;
$$;
create trigger photos_sync_face_eligibility
before update of face_search_eligible, moderation_status, deleted_at on public.photos
for each row when (old.face_search_eligible is distinct from new.face_search_eligible
  or old.moderation_status is distinct from new.moderation_status
  or old.deleted_at is distinct from new.deleted_at)
execute function private.sync_photo_face_eligibility();
