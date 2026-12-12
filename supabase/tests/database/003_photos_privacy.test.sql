-- PHOTO-01 / ART-05 / ART-07 / QA-03 (partial)
-- Photo tables: RLS on, server-only tables closed to clients, GPS never readable,
-- service-only functions not executable by users.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select bool_and(relrowsecurity) from pg_class where oid in (
  'public.photos'::regclass, 'public.upload_sessions'::regclass, 'public.photo_assets'::regclass,
  'public.photo_validation_results'::regclass, 'public.photo_moderation_events'::regclass,
  'public.face_search_sessions'::regclass, 'public.face_index_entries'::regclass, 'public.consent_records'::regclass,
  'public.artist_photo_associations'::regclass, 'public.artist_photo_favorites'::regclass,
  'public.photo_publications'::regclass, 'public.guest_sessions'::regclass)), 'RLS enabled on every photo/face table');

-- ------------------------------------------------------------ anon
set local role anon;
select throws_ok('select id from public.photos', '42501', null, 'anon cannot read photos');
select throws_ok('select id from public.upload_sessions', '42501', null, 'anon cannot read upload sessions');
select throws_ok('select id from public.guest_sessions', '42501', null, 'anon cannot read guest sessions');
reset role;

-- ------------------------------------------------------------ authenticated (organizer of festival-a)
select pg_temp.login('00000000-0000-4000-a000-000000000002');
select throws_ok('select gps from public.photos', '42501', null, 'GPS column is never readable by clients');
select throws_ok('select storage_key from public.photos', '42501', null, 'storage keys are never readable by clients');
select throws_ok('select content_hash from public.photos', '42501', null, 'content hashes are never readable by clients');
select throws_ok('select id from public.upload_sessions', '42501', null, 'upload sessions are server-only');
select throws_ok('select id from public.face_index_entries', '42501', null, 'face index is server-only');
select throws_ok('select id from public.consent_records', '42501', null, 'consent records are server-only');
select throws_ok('select id from public.photo_share_links', '42501', null, 'share links are server-only');
select throws_ok(
  $$select public.match_photo_artists('00000000-0000-4000-a000-0000000000aa')$$,
  '42501', null, 'artist matching is service-role only');
select throws_ok(
  $$select public.festival_upload_window((select id from public.festivals where slug = 'festival-a'))$$,
  '42501', null, 'upload window helper is service-role only');
select throws_ok(
  $$insert into public.photo_moderation_events (photo_id, festival_id, actor_type, from_status, to_status)
    values (gen_random_uuid(), gen_random_uuid(), 'user', 'PENDING', 'APPROVED')$$,
  '42501', null, 'moderation events cannot be forged by clients');
reset role;

-- ------------------------------------------------------------ favorites RLS (artist without associations)
select pg_temp.login('00000000-0000-4000-a000-000000000004');
select throws_ok(
  $$insert into public.artist_photo_favorites (artist_id, photo_id, festival_id)
    values (gen_random_uuid(), gen_random_uuid(), (select id from public.festivals where slug = 'festival-a'))$$,
  '42501', null, 'artists cannot favorite photos of other artists or unmatched photos');
reset role;

-- ------------------------------------------------------------ statistics authorization (STAT-01/02)
select pg_temp.login('00000000-0000-4000-a000-000000000006');
select throws_ok(
  $$select public.festival_stats_overview((select id from public.festivals where slug = 'festival-a'))$$,
  'P0002', null, 'fans cannot read festival statistics');
reset role;
select pg_temp.login('00000000-0000-4000-a000-000000000003');
select throws_ok(
  $$select public.festival_stats_photos((select id from public.festivals where slug = 'festival-a'), now() - interval '1 day', now())$$,
  'P0002', null, 'organizers of other festivals cannot read statistics');
reset role;
select pg_temp.login('00000000-0000-4000-a000-000000000002');
select ok(
  (public.festival_stats_overview((select id from public.festivals where slug = 'festival-a'))) ? 'photos',
  'organizers read their festival overview');
select throws_ok(
  $$select public.festival_stats_photos((select id from public.festivals where slug = 'festival-a'), now() - interval '30 days', now(), 'hour')$$,
  '22023', null, 'hourly statistics are bounded to 14 days');
reset role;

-- ------------------------------------------------------------ append-only
-- Create a real event (inside this transaction) so the row-level trigger has something to protect.
insert into public.upload_sessions (id, festival_id, idempotency_key, expires_at)
values ('00000000-0000-4000-b000-000000000001', (select id from public.festivals where slug = 'festival-a'),
        'pgtap-0001', now() + interval '1 hour');
insert into public.photos (id, festival_id, upload_session_id, storage_key, declared_content_type,
                           declared_size_bytes, terms_version)
values ('00000000-0000-4000-b000-000000000002', (select id from public.festivals where slug = 'festival-a'),
        '00000000-0000-4000-b000-000000000001', 'pgtap/original', 'image/jpeg', 1000, '2026-12');
insert into public.photo_moderation_events (photo_id, festival_id, actor_type, from_status, to_status)
values ('00000000-0000-4000-b000-000000000002', (select id from public.festivals where slug = 'festival-a'),
        'system', 'PENDING', 'APPROVED');
select throws_ok(
  $$delete from public.photo_moderation_events where photo_id = '00000000-0000-4000-b000-000000000002'$$,
  '42501', null, 'moderation events are append-only (even for the service role)');

select * from finish();
rollback;
