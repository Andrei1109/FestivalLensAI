-- FACE live scan (ADR-017) — Owner: Developer 1.
-- A face search may hold up to 5 guided scan frames (frame 0 frontal, then the head turned to both
-- sides). Each frame yields one embedding. A photo matches when its best similarity to any frame
-- reaches the threshold. No new table: one column and one trusted function.

alter table public.face_search_sessions
  add column selfie_frames smallint not null default 1,
  add constraint face_search_sessions_selfie_frames check (selfie_frames between 1 and 5);

comment on column public.face_search_sessions.selfie_frames is
  'Number of live-scan frames the client must upload (1 = single selfie). Frames are deleted after processing.';

-- Same guards as complete_face_search, with up to 5 probe embeddings (jsonb array of 128-d arrays).
create function public.complete_face_search_scan(
  p_id uuid, p_embeddings jsonb, p_provider text, p_model text, p_threshold double precision
) returns void language plpgsql set search_path = '' as $$
declare s public.face_search_sessions;
begin
  if pg_catalog.jsonb_typeof(p_embeddings) <> 'array'
    or pg_catalog.jsonb_array_length(p_embeddings) not between 1 and 5 then
    raise exception 'between 1 and 5 embeddings are required' using errcode = '22023';
  end if;
  select * into s from public.face_search_sessions where id = p_id for update;
  if not found or s.status <> 'PROCESSING' or s.expires_at <= now() or s.selfie_expires_at <= now()
    or not exists (select 1 from public.consent_records where id = s.consent_record_id and withdrawn_at is null)
  then return; end if;

  with probes as (
    select (v::text)::extensions.vector as embedding
    from pg_catalog.jsonb_array_elements(p_embeddings) as items(v)
  )
  insert into public.face_search_results (search_id, festival_id, photo_id, similarity)
  select s.id, s.festival_id, e.photo_id,
    greatest(0, least(1, max(1 - (e.embedding operator(extensions.<=>) q.embedding))))
  from public.face_index_entries e
  join public.photos p on p.id = e.photo_id and p.festival_id = e.festival_id
  cross join probes q
  where e.festival_id = s.festival_id and e.provider = p_provider and e.model_version = p_model
    and e.status = 'INDEXED' and e.embedding is not null
    and p.face_search_eligible and p.moderation_status = 'APPROVED' and p.deleted_at is null
    and 1 - (e.embedding operator(extensions.<=>) q.embedding) >= p_threshold
  group by e.photo_id
  on conflict (search_id, photo_id) do update set similarity = excluded.similarity;
  update public.face_search_sessions set status = 'COMPLETED', completed_at = now() where id = s.id;
end;
$$;

revoke all on function public.complete_face_search_scan(uuid,jsonb,text,text,double precision)
  from public, anon, authenticated;
grant execute on function public.complete_face_search_scan(uuid,jsonb,text,text,double precision)
  to service_role;
