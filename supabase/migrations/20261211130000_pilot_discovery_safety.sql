alter table public.photos add column face_search_audience text[] not null default '{}';

-- A challenge image is claimed before inference. The advisory lock serializes
-- equal hashes without rewriting historical submissions containing duplicates.
create function public.claim_submission_image(p_id uuid, p_hash text)
returns boolean language plpgsql set search_path = '' as $$
declare s public.challenge_submissions;
begin
  select * into s from public.challenge_submissions where id = p_id for update;
  if not found then raise exception 'submission not found' using errcode = 'P0002'; end if;
  if p_hash !~ '^[a-f0-9]{64}$' then raise exception 'invalid hash'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(s.challenge_id::text || p_hash, 0));
  if exists (select 1 from public.challenge_submissions where challenge_id = s.challenge_id
      and content_hash = p_hash and id <> p_id) then return false; end if;
  update public.challenge_submissions set content_hash = p_hash where id = p_id;
  return true;
end;
$$;

create function public.withdraw_face_search(p_id uuid)
returns void language plpgsql set search_path = '' as $$
declare s public.face_search_sessions;
begin
  select * into s from public.face_search_sessions where id = p_id for update;
  if not found then return; end if;
  update public.face_search_sessions set status = 'DELETED' where id = p_id;
  update public.consent_records set withdrawn_at = coalesce(withdrawn_at, now()) where id = s.consent_record_id;
  delete from public.face_search_results where search_id = p_id;
end;
$$;

create function public.set_photo_discovery(p_festival uuid, p_photo uuid, p_actor uuid,
  p_eligible boolean, p_audience text[]) returns void language plpgsql set search_path = '' as $$
declare p public.photos;
begin
  select * into p from public.photos where id = p_photo and festival_id = p_festival and deleted_at is null for update;
  if not found then raise exception 'photo not found' using errcode = 'P0002'; end if;
  if p_eligible and (p.processing_status <> 'COMPLETED' or p.moderation_status <> 'APPROVED') then
    raise exception 'photo not ready' using errcode = '22023'; end if;
  update public.photos set face_search_eligible = p_eligible,
    face_search_audience = case when p_eligible then p_audience else '{}'::text[] end where id = p_photo;
  perform private.write_audit('user', p_actor, p_festival, 'photo.discovery_policy', 'photo', p_photo::text);
end;
$$;

revoke all on function public.claim_submission_image(uuid,text), public.withdraw_face_search(uuid),
  public.set_photo_discovery(uuid,uuid,uuid,boolean,text[]) from public, anon, authenticated;
grant execute on function public.claim_submission_image(uuid,text), public.withdraw_face_search(uuid),
  public.set_photo_discovery(uuid,uuid,uuid,boolean,text[]) to service_role;
