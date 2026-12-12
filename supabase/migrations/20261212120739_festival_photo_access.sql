alter table public.photos add column face_search_download boolean not null default false;
drop function public.set_photo_discovery(uuid,uuid,uuid,boolean,text[]);
create function public.set_photo_discovery(p_festival uuid, p_photo uuid, p_actor uuid,
  p_eligible boolean, p_audience text[], p_download boolean default false) returns void language plpgsql set search_path = '' as $$
declare p public.photos;
begin
  select * into p from public.photos where id = p_photo and festival_id = p_festival and deleted_at is null for update;
  if not found then raise exception 'photo not found' using errcode = 'P0002'; end if;
  if p_eligible and (p.processing_status <> 'COMPLETED' or p.moderation_status <> 'APPROVED') then
    raise exception 'photo not ready' using errcode = '22023'; end if;
  update public.photos set face_search_eligible = p_eligible, face_search_download = p_eligible and p_download,
    face_search_audience = case when p_eligible then p_audience else '{}'::text[] end where id = p_photo;
  perform private.write_audit('user', p_actor, p_festival, 'photo.discovery_policy', 'photo', p_photo::text);
end;
$$;


revoke all on function public.set_photo_discovery(uuid,uuid,uuid,boolean,text[],boolean) from public, anon, authenticated;
grant execute on function public.set_photo_discovery(uuid,uuid,uuid,boolean,text[],boolean) to service_role;

-- A time alone must never expose an image to simultaneous stages.
create or replace function public.match_photo_artists(p_photo_id uuid, p_tolerance interval default interval '15 minutes')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  candidate public.performances;
  photo public.photos;
begin
  select * into photo from public.photos where id = p_photo_id for update;
  if photo.moderation_status = 'APPROVED' and photo.deleted_at is null then
    select perf.* into candidate from public.performances perf
      where perf.festival_id = photo.festival_id and perf.status = 'SCHEDULED'
        and photo.captured_at between perf.starts_at - p_tolerance and perf.ends_at + p_tolerance
        and not exists (
          select 1 from public.performances other
          where other.festival_id = perf.festival_id and other.status = 'SCHEDULED' and other.id <> perf.id
            and photo.captured_at between other.starts_at - p_tolerance and other.ends_at + p_tolerance
        );
  end if;
  delete from public.artist_photo_associations
    where photo_id = p_photo_id and performance_id is distinct from candidate.id;
  if candidate.id is null then return 0; end if;
  insert into public.artist_photo_associations
    (festival_id, performance_id, artist_id, photo_id, stage_match, time_match, confidence)
    values (photo.festival_id, candidate.id, candidate.artist_id, photo.id, false, true, 'LOW')
    on conflict on constraint artist_photo_associations_uq do update
      set stage_match = false, confidence = 'LOW';
  return 1;
end;
$$;
