-- BRAND-06 / CHALL-01..08 / SUB-02 / REW-03..06 / STAT-04 / QA-05 (partial)
-- Authorization of the Developer 2 functions, rule-version immutability, reward inventory.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

create temporary table ids as
select
  '00000000-0000-4000-a000-000000000002'::uuid as org_a,
  '00000000-0000-4000-a000-000000000003'::uuid as org_b,
  '00000000-0000-4000-a000-000000000005'::uuid as brand_user,
  '00000000-0000-4000-a000-000000000006'::uuid as fan,
  (select id from public.festivals where slug = 'festival-a') as fest_a;
grant select on ids to anon, authenticated;

create temporary table t (k text primary key, v uuid);
grant select, insert, update on t to authenticated;

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

create temporary table r as select
  '[{"id":"person","type":"minimum_people","count":1,"required":true}]'::jsonb as v1,
  '[{"id":"person","type":"minimum_people","count":2,"required":true}]'::jsonb as v2;
grant select on r to authenticated;

update public.festivals set starts_at=now()-interval '2 hours',ends_at=now()+interval '2 days' where id=(select fest_a from ids);
update public.festival_zones set archived_at=now() where festival_id=(select fest_a from ids) and kind='FESTIVAL_BOUNDARY';
select is((select outcome from private.event_presence((select fest_a from ids),44,26,10,now())),'LOCATION_UNAVAILABLE','no boundary fails closed');
insert into public.festival_zones(festival_id,kind,name,geom) values ((select fest_a from ids),'FESTIVAL_BOUNDARY','Test',st_multi(st_makeenvelope(26,44,27,45,4326)));
select is((select outcome from private.event_presence((select fest_a from ids),44,26,10,now())),'INSIDE','edge accepted');
select is((select outcome from private.event_presence((select fest_a from ids),43,26,10,now())),'OUTSIDE_ZONE','outside denied');
select is((select outcome from private.event_presence((select fest_a from ids),44,26,10,now()-interval '2 min')),'LOCATION_INVALID','stale denied');
select is((select outcome from private.event_presence((select fest_a from ids),44,26,51,now())),'LOCATION_INVALID','imprecise denied');

-- ------------------------------------------------------------ brands
select pg_temp.login((select org_b from ids));
select throws_ok(
  $$select public.create_festival_brand((select fest_a from ids), 'Intruder', 'pgtap-intruder')$$,
  'P0002', null, 'organizer of another festival cannot create brands here');
reset role;

select pg_temp.login((select org_a from ids));
insert into t values ('brand', public.create_festival_brand((select fest_a from ids), 'PgTap Brand', 'pgtap-brand-' || substr(md5(random()::text), 1, 8)));
select isnt((select v from t where k = 'brand'), null, 'organizer creates a brand for their festival');
reset role;

insert into public.brand_memberships (brand_id, user_id, role)
  values ((select v from t where k = 'brand'), (select brand_user from ids), 'MANAGER');

-- ------------------------------------------------------------ challenges
select pg_temp.login((select fan from ids));
select throws_ok(
  $$select public.create_challenge((select fest_a from ids), (select v from t where k = 'brand'), null, 'Nope', 'nope-chal',
      'x', null, now(), now() + interval '1 day', null, 3, 1, 'NOT_REQUIRED', false, (select v1 from r), '{}', '{}')$$,
  'P0002', null, 'fans cannot create challenges');
select is((select count(*)::int from public.challenges where brand_id = (select v from t where k = 'brand')), 0,
  'fans see no challenges of the brand');
reset role;

select pg_temp.login((select brand_user from ids));
insert into t values ('chal', public.create_challenge((select fest_a from ids), (select v from t where k = 'brand'), null,
  'PgTap challenge', 'pgtap-chal', 'desc', null, now() - interval '1 hour', now() + interval '1 day', null, 3, 1,
  'NOT_REQUIRED', false, (select v1 from r), '{}', '{}'));
select isnt((select v from t where k = 'chal'), null, 'brand manager creates a challenge');
select is((select version from public.challenge_versions where challenge_id = (select v from t where k = 'chal')), 1,
  'first rule version is 1');
select throws_ok(
  $$select public.create_challenge((select fest_a from ids), (select v from t where k = 'brand'), null, 'Bad zone', 'pgtap-bad-zone',
      'x', null, now(), now() + interval '1 day', null, 3, 1, 'NOT_REQUIRED', false, (select v1 from r),
      array['00000000-0000-4000-a000-0000000000ff'::uuid], '{}')$$,
  '23503', null, 'unknown zones are rejected');
select is(public.set_challenge_rules((select v from t where k = 'chal'), (select v2 from r), '{}', '{}'), 1,
  'draft rules are edited in place');
select is(public.transition_challenge_status((select v from t where k = 'chal'), 'ACTIVE'), 'ACTIVE'::public.challenge_status,
  'manager activates the challenge');
select is(public.set_challenge_rules((select v from t where k = 'chal'), (select v1 from r), '{}', '{}'), 2,
  'published rules create version 2');
select throws_ok(
  $$select public.transition_challenge_status((select v from t where k = 'chal'), 'DRAFT')$$,
  '22023', null, 'ACTIVE -> DRAFT is not allowed');
reset role;

select throws_ok(
  $$update public.challenge_versions set rules = '[]'::jsonb
      where challenge_id = (select v from t where k = 'chal') and version = 1$$,
  '42501', null, 'locked versions are immutable even for the service role');

-- ------------------------------------------------------------ submissions / rewards
select pg_temp.login((select fan from ids));
select throws_ok(
  $$select * from public.create_challenge_submission(gen_random_uuid(), (select v from t where k = 'chal'),
      (select fan from ids), 'pgtap-key-0001', 'k', 'image/jpeg', 10, 'v', false, false, interval '1 hour',44.5,26.5,5,now())$$,
  '42501', null, 'fans cannot call the submission function directly');
select throws_ok(
  $$select * from public.redeem_reward(repeat('a', 64), (select v from t where k = 'brand'), (select fan from ids))$$,
  '42501', null, 'fans cannot call redeem_reward directly');
reset role;

insert into public.rewards (festival_id, brand_id, challenge_id, title, total_quantity)
  select (select fest_a from ids), (select v from t where k = 'brand'), (select v from t where k = 'chal'), 'Prize', 1;

insert into t select 'sub1', submission_id from public.create_challenge_submission(gen_random_uuid(), (select v from t where k = 'chal'),
  (select fan from ids), 'pgtap-key-0002', 'pgtap/sub1', 'image/jpeg', 10, 'v', false, false, interval '1 hour',44.5,26.5,5,now());
insert into t select 'sub2', submission_id from public.create_challenge_submission(gen_random_uuid(), (select v from t where k = 'chal'),
  (select org_b from ids), 'pgtap-key-0003', 'pgtap/sub2', 'image/jpeg', 10, 'v', false, false, interval '1 hour',44.5,26.5,5,now());
update public.challenge_submissions set processing_status = 'COMPLETED', validation_status = 'APPROVED', moderation_status = 'PASSED'
  where id in ((select v from t where k = 'sub1'), (select v from t where k = 'sub2'));

select is((select outcome from public.allocate_reward((select v from t where k = 'sub1'), gen_random_uuid(), repeat('b', 64))),
  'ALLOCATED', 'first approved submission gets the reward');
select is((select outcome from public.allocate_reward((select v from t where k = 'sub1'), gen_random_uuid(), repeat('c', 64))),
  'ALLOCATED', 'allocation is idempotent per submission');
select is((select outcome from public.allocate_reward((select v from t where k = 'sub2'), gen_random_uuid(), repeat('d', 64))),
  'OUT_OF_STOCK', 'stock never goes negative');
select is((select allocated_count from public.rewards where challenge_id = (select v from t where k = 'chal')), 1,
  'exactly one unit allocated');

-- ------------------------------------------------------------ analytics
select pg_temp.login((select org_b from ids));
select throws_ok(
  $$select * from public.brand_challenge_stats((select v from t where k = 'brand'))$$,
  'P0002', null, 'outsiders cannot read brand analytics');
reset role;
select pg_temp.login((select brand_user from ids));
select is((select approved from public.brand_challenge_stats((select v from t where k = 'brand'))
           where challenge_id = (select v from t where k = 'chal')), 2, 'brand member reads aggregates');
reset role;

select * from finish();
rollback;
