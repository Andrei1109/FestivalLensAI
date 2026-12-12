-- STAT-01 / STAT-02 — Organizer statistics. Aggregates only (no personal data, no photo ids).
-- SECURITY DEFINER with an explicit organizer check; callable by authenticated users and the service role.

create or replace function private.require_festival_organizer(p_festival_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not private.has_festival_role(p_festival_id, array['ORGANIZER']::public.festival_role[])
     and not private.is_platform_admin() then
    raise exception 'festival not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function private.require_festival_organizer(uuid) from public, anon;
grant execute on function private.require_festival_organizer(uuid) to authenticated, service_role;

-- STAT-01: one-row overview.
create or replace function public.festival_stats_overview(p_festival_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  perform private.require_festival_organizer(p_festival_id);
  select jsonb_build_object(
    'photos', jsonb_build_object(
      'total', count(*) filter (where p.processing_status <> 'AWAITING_UPLOAD'),
      'approved', count(*) filter (where p.moderation_status = 'APPROVED'),
      'rejected', count(*) filter (where p.moderation_status = 'REJECTED'),
      'pendingReview', count(*) filter (where p.moderation_status = 'PENDING_REVIEW'),
      'hidden', count(*) filter (where p.moderation_status = 'HIDDEN'),
      'processing', count(*) filter (where p.processing_status in ('QUEUED', 'PROCESSING')),
      'failed', count(*) filter (where p.processing_status = 'FAILED'),
      'uploadMissing', count(*) filter (where p.processing_status = 'UPLOAD_MISSING')
    ),
    'uploaders', jsonb_build_object(
      'accounts', count(distinct p.uploader_user_id),
      'guests', count(distinct p.guest_session_id)
    ),
    'storageBytes', coalesce(sum(p.size_bytes), 0)
  ) into v
  from public.photos p
  where p.festival_id = p_festival_id and p.deleted_at is null;

  return v || jsonb_build_object(
    'stages', (select count(*) from public.stages s where s.festival_id = p_festival_id and s.archived_at is null),
    'artists', (select count(*) from public.festival_artists fa where fa.festival_id = p_festival_id and fa.status = 'ACTIVE'),
    'performances', (select count(*) from public.performances pf where pf.festival_id = p_festival_id and pf.status = 'SCHEDULED'),
    'artistMatchedPhotos', (select count(distinct a.photo_id) from public.artist_photo_associations a where a.festival_id = p_festival_id),
    'guestSessions', (select count(*) from public.guest_sessions g where g.festival_id = p_festival_id),
    'members', (
      select coalesce(jsonb_object_agg(role, n), '{}'::jsonb) from (
        select m.role, count(*) as n from public.festival_memberships m
        where m.festival_id = p_festival_id and m.status = 'ACTIVE' group by m.role
      ) r
    )
  );
end;
$$;
revoke all on function public.festival_stats_overview(uuid) from public, anon;
grant execute on function public.festival_stats_overview(uuid) to authenticated, service_role;

-- STAT-02: uploads per bucket (hour/day) in a bounded range + validation breakdown.
create or replace function public.festival_stats_photos(
  p_festival_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_bucket text default 'hour'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_festival_organizer(p_festival_id);
  if p_bucket not in ('hour', 'day') then
    raise exception 'bucket must be hour or day' using errcode = '22023', hint = 'INVALID_BUCKET';
  end if;
  if p_to <= p_from or p_to - p_from > interval '93 days'
     or (p_bucket = 'hour' and p_to - p_from > interval '14 days') then
    raise exception 'range too large' using errcode = '22023', hint = 'INVALID_RANGE';
  end if;
  return jsonb_build_object(
    'bucket', p_bucket,
    'uploads', (
      select coalesce(jsonb_agg(jsonb_build_object('t', t, 'count', n) order by t), '[]'::jsonb) from (
        select date_trunc(p_bucket, p.created_at) as t, count(*) as n
        from public.photos p
        where p.festival_id = p_festival_id and p.deleted_at is null
          and p.processing_status <> 'AWAITING_UPLOAD'
          and p.created_at >= p_from and p.created_at < p_to
        group by 1
      ) b
    ),
    'reasonCodes', (
      select coalesce(jsonb_object_agg(code, n), '{}'::jsonb) from (
        select unnest(p.reason_codes) as code, count(*) as n
        from public.photos p
        where p.festival_id = p_festival_id and p.deleted_at is null
          and p.created_at >= p_from and p.created_at < p_to
        group by 1
      ) r
    ),
    'checks', (
      select coalesce(jsonb_object_agg(check_type, outcomes), '{}'::jsonb) from (
        select check_type, jsonb_object_agg(outcome, n) as outcomes from (
          select v.check_type, v.outcome, count(*) as n
          from public.photo_validation_results v
          join public.photos p on p.id = v.photo_id
          where v.festival_id = p_festival_id and p.created_at >= p_from and p.created_at < p_to
          group by 1, 2
        ) x group by check_type
      ) c
    )
  );
end;
$$;
revoke all on function public.festival_stats_photos(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.festival_stats_photos(uuid, timestamptz, timestamptz, text) to authenticated, service_role;
