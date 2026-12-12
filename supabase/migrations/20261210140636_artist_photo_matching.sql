-- ART-05 — Associate approved photos with artist performances.
--
-- Rules (set-based, idempotent):
--   * time match: photo.captured_at within [starts_at - tolerance, ends_at + tolerance]
--     of a SCHEDULED performance of the same festival
--   * stage match: photo GPS covered by the performance stage's zone
--   * HIGH  = time match AND stage match
--   * LOW   = time match, but the photo has no GPS or the stage has no zone
--   * none  = GPS known and outside the stage zone (a different stage at the same time)
-- Service role only (called by the photo pipeline and moderation after authorization).

create or replace function public.match_photo_artists(p_photo_id uuid, p_tolerance interval default interval '15 minutes')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  -- Associations only exist for approved photos; clear stale ones first.
  delete from public.artist_photo_associations a
  where a.photo_id = p_photo_id
    and not exists (
      select 1 from public.photos p
      where p.id = p_photo_id and p.moderation_status = 'APPROVED' and p.deleted_at is null
    );

  with candidates as (
    select
      p.festival_id,
      perf.id as performance_id,
      perf.artist_id,
      p.id as photo_id,
      (p.gps is not null and z.geom is not null and extensions.st_covers(z.geom, p.gps)) as stage_match,
      (p.gps is null or z.geom is null) as stage_unknown
    from public.photos p
    join public.performances perf
      on perf.festival_id = p.festival_id
     and perf.status = 'SCHEDULED'
     and p.captured_at >= perf.starts_at - p_tolerance
     and p.captured_at <= perf.ends_at + p_tolerance
    join public.stages s on s.id = perf.stage_id
    left join public.festival_zones z on z.id = s.zone_id and z.archived_at is null
    where p.id = p_photo_id
      and p.moderation_status = 'APPROVED'
      and p.deleted_at is null
      and p.captured_at is not null
  ),
  upserted as (
    insert into public.artist_photo_associations
      (festival_id, performance_id, artist_id, photo_id, stage_match, time_match, confidence)
    select festival_id, performance_id, artist_id, photo_id, stage_match, true,
           case when stage_match then 'HIGH' else 'LOW' end
    from candidates
    where stage_match or stage_unknown
    on conflict on constraint artist_photo_associations_uq do update
      set stage_match = excluded.stage_match,
          confidence = excluded.confidence
    returning 1
  )
  select count(*)::integer into v_count from upserted;

  -- Drop associations that no longer match (performance moved, stage changed).
  delete from public.artist_photo_associations a
  where a.photo_id = p_photo_id
    and not exists (
      select 1
      from public.photos p
      join public.performances perf on perf.id = a.performance_id and perf.status = 'SCHEDULED'
      join public.stages s on s.id = perf.stage_id
      left join public.festival_zones z on z.id = s.zone_id and z.archived_at is null
      where p.id = p_photo_id
        and p.captured_at between perf.starts_at - p_tolerance and perf.ends_at + p_tolerance
        and (p.gps is null or z.geom is null or extensions.st_covers(z.geom, p.gps))
    );
  return v_count;
end;
$$;

revoke all on function public.match_photo_artists(uuid, interval) from public, anon, authenticated;
grant execute on function public.match_photo_artists(uuid, interval) to service_role;
