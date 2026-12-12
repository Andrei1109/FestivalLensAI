-- FEST-04 / FEST-07 / FEST-08 / FEST-09 / QA-03 (partial)
-- Zones (PostGIS), stages, artists, performances and the festival lifecycle under RLS.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

create temporary table ids as
select
  '00000000-0000-4000-a000-000000000002'::uuid as org_a,
  '00000000-0000-4000-a000-000000000003'::uuid as org_b,
  '00000000-0000-4000-a000-000000000006'::uuid as fan,
  (select id from public.festivals where slug = 'festival-a') as fest_a,
  (select id from public.festivals where slug = 'festival-b') as fest_b;
grant select on ids to anon, authenticated;

create temporary table t (k text primary key, v uuid);
grant select, insert, update on t to authenticated;

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

-- Bucharest-ish square boundary and a stage polygon inside it.
create temporary table g as select
  '{"type":"Polygon","coordinates":[[[26.00,44.40],[26.10,44.40],[26.10,44.50],[26.00,44.50],[26.00,44.40]]]}'::jsonb as boundary,
  '{"type":"Polygon","coordinates":[[[26.02,44.42],[26.03,44.42],[26.03,44.43],[26.02,44.43],[26.02,44.42]]]}'::jsonb as stage,
  '{"type":"Polygon","coordinates":[[[27.00,45.00],[27.01,45.00],[27.01,45.01],[27.00,45.01],[27.00,45.00]]]}'::jsonb as outside,
  '{"type":"Polygon","coordinates":[[[0,0],[1,1],[1,0],[0,1],[0,0]]]}'::jsonb as bowtie,
  '{"type":"Polygon","coordinates":[[[0,0],[200,0],[200,1],[0,0]]]}'::jsonb as out_of_range;
grant select on g to authenticated;

select ok((select relrowsecurity from pg_class where oid = 'public.festival_zones'::regclass), 'RLS enabled on festival_zones');
select ok((select relrowsecurity from pg_class where oid = 'public.performances'::regclass), 'RLS enabled on performances');

-- ------------------------------------------------------------ geometry validation
select is((select reason from public.geo_validate_geometry((select bowtie from g))), 'SELF_INTERSECTION', 'self-intersecting polygon rejected');
select is((select reason from public.geo_validate_geometry((select out_of_range from g))), 'COORDINATE_OUT_OF_RANGE', 'out-of-range coordinates rejected');
select is((select reason from public.geo_validate_geometry('{"type":"Point","coordinates":[0,0]}')), 'INVALID_GEOJSON', 'non-polygon rejected');

-- ------------------------------------------------------------ zones
select pg_temp.login((select org_a from ids));
insert into t values ('boundary', public.upsert_festival_zone((select fest_a from ids), null, 'FESTIVAL_BOUNDARY', 'Site', (select boundary from g)));
select isnt((select v from t where k = 'boundary'), null, 'organizer creates the festival boundary');
select throws_ok(
  $$select public.upsert_festival_zone((select fest_a from ids), null, 'FESTIVAL_BOUNDARY', 'Second', (select boundary from g))$$,
  '23505', null, 'only one active boundary per festival');
insert into t values ('stagezone', public.upsert_festival_zone((select fest_a from ids), null, 'STAGE', 'Main stage area', (select stage from g)));
insert into t values ('outzone', public.upsert_festival_zone((select fest_a from ids), null, 'STAGE', 'Far away', (select outside from g)));
select throws_ok(
  $$select public.upsert_festival_zone((select fest_a from ids), null, 'STAGE', 'Bad', (select bowtie from g))$$,
  '22023', null, 'invalid geometry rejected by upsert');
select throws_ok(
  $$select public.upsert_festival_zone((select fest_a from ids), (select v from t where k = 'boundary'), 'FESTIVAL_BOUNDARY', 'X', (select stage from g), 'brands')$$,
  '42501', null, 'users cannot write brand-owned zones (bypass regression)');
reset role;

select pg_temp.login((select org_b from ids));
select throws_ok(
  $$select public.upsert_festival_zone((select fest_a from ids), null, 'STAGE', 'Intruder', (select stage from g))$$,
  '42501', null, 'organizer of another festival cannot create zones');
select throws_ok(
  $$select public.upsert_festival_zone((select fest_a from ids), null, 'STAGE', 'Intruder', (select stage from g), 'brands')$$,
  '42501', null, 'owner_module=brands does not bypass authorization');
select is((select count(*)::int from public.festival_zones where festival_id = (select fest_a from ids)), 0, 'other organizers cannot see zones');
reset role;

select pg_temp.login((select fan from ids));
select is((select count(*)::int from public.festival_zones where festival_id = (select fest_a from ids)), 3, 'festival members can list zones');
select throws_ok('select geom from public.festival_zones', '42501', null, 'raw geometry column is not readable by clients');
reset role;

-- ------------------------------------------------------------ geo checks (service path)
select is((select status from public.geo_point_in_festival((select fest_a from ids), 44.45, 26.05)), 'inside', 'point inside boundary');
select is((select reason from public.geo_point_in_festival((select fest_a from ids), 45.5, 26.05)), 'OUTSIDE_ZONE', 'point outside boundary');

-- ------------------------------------------------------------ stages and performances
select pg_temp.login((select org_a from ids));
select throws_ok(
  $$insert into public.stages (festival_id, name, zone_id) values ((select fest_a from ids), 'Out', (select v from t where k = 'outzone'))$$,
  '23514', null, 'stage zone must lie within the boundary');
insert into public.stages (festival_id, name, zone_id) values ((select fest_a from ids), 'Main', (select v from t where k = 'stagezone'));
insert into t values ('stage', (select id from public.stages where festival_id = (select fest_a from ids) and name = 'Main'));
insert into t values ('artist', public.create_festival_artist((select fest_a from ids), 'Synthetic Band'));
insert into public.performances (festival_id, stage_id, artist_id, starts_at, ends_at)
values ((select fest_a from ids), (select v from t where k = 'stage'), (select v from t where k = 'artist'),
        '2027-07-11 20:00:00+03', '2027-07-11 21:00:00+03');
select throws_ok(
  $$insert into public.performances (festival_id, stage_id, artist_id, starts_at, ends_at)
    values ((select fest_a from ids), (select v from t where k = 'stage'), (select v from t where k = 'artist'),
            '2027-07-11 20:30:00+03', '2027-07-11 21:30:00+03')$$,
  '23P01', null, 'overlapping performances on one stage are rejected');
select lives_ok(
  $$insert into public.performances (festival_id, stage_id, artist_id, starts_at, ends_at)
    values ((select fest_a from ids), (select v from t where k = 'stage'), (select v from t where k = 'artist'),
            '2027-07-11 21:00:00+03', '2027-07-11 22:00:00+03')$$,
  'back-to-back performances are allowed');
select throws_ok(
  $$insert into public.performances (festival_id, stage_id, artist_id, starts_at, ends_at)
    values ((select fest_a from ids), (select v from t where k = 'stage'), (select v from t where k = 'artist'),
            '2027-08-11 20:00:00+03', '2027-08-11 21:00:00+03')$$,
  '23514', null, 'performance outside the festival window is rejected');

-- ------------------------------------------------------------ lifecycle
select throws_ok(
  $$select public.transition_festival_status((select fest_a from ids), 'ENDED')$$,
  '22023', null, 'PUBLISHED -> ENDED is not a valid transition');
select is(public.transition_festival_status((select fest_a from ids), 'ACTIVE'), 'ACTIVE'::public.festival_status, 'PUBLISHED -> ACTIVE');
reset role;

select * from finish();
rollback;
