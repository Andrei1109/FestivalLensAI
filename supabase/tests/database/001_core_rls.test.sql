-- AUTH-03 / AUTH-07 / FEST-10 (partial) / QA-03 (partial)
-- RLS and isolation tests for the core identity + festival schema.
-- Runs as the real restricted roles (anon / authenticated) with simulated JWT claims.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

-- Fixture ids (see supabase/seed.sql)
create temporary table ids as
select
  '00000000-0000-4000-a000-000000000001'::uuid as superadmin,
  '00000000-0000-4000-a000-000000000002'::uuid as org_a,
  '00000000-0000-4000-a000-000000000003'::uuid as org_b,
  '00000000-0000-4000-a000-000000000004'::uuid as artist_a,
  '00000000-0000-4000-a000-000000000005'::uuid as brand_a,
  '00000000-0000-4000-a000-000000000006'::uuid as fan,
  (select id from public.festivals where slug = 'festival-a') as fest_a,
  (select id from public.festivals where slug = 'festival-b') as fest_b;
grant select on ids to anon, authenticated;

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

-- ---------------------------------------------------------------- schema-level
select ok((select relrowsecurity from pg_class where oid = 'public.festivals'::regclass), 'RLS enabled on festivals');
select ok((select relrowsecurity from pg_class where oid = 'public.festival_memberships'::regclass), 'RLS enabled on memberships');
select ok((select relrowsecurity from pg_class where oid = 'public.audit_logs'::regclass), 'RLS enabled on audit_logs');
select ok((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass), 'RLS enabled on profiles');

-- ---------------------------------------------------------------- anon
set local role anon;
select throws_ok('select * from public.festivals', '42501', null, 'anon cannot read festivals table');
select is((select count(*)::int from public.get_public_festival('festival-a')), 1, 'anon reads PUBLISHED festival via public function');
select is((select count(*)::int from public.get_public_festival('festival-b')), 0, 'anon cannot read DRAFT festival via public function');
select throws_ok(
  $$select public.admin_create_festival('X', 'xxx-anon', 'UTC', now(), now() + interval '1 day', '00000000-0000-4000-a000-000000000006')$$,
  '42501', null, 'anon cannot create festivals');
reset role;

-- ---------------------------------------------------------------- organizer A
select pg_temp.login((select org_a from ids));
-- Restricted to seed rows: integration tests may add festivals/members to the local DB.
select results_eq($$select slug from public.festivals where slug in ('festival-a', 'festival-b') order by slug$$,
  $$values ('festival-a'::text)$$,
  'organizer A sees festival A and not festival B');
select is((select count(*)::int from public.festival_memberships
           where festival_id = (select fest_a from ids)
             and user_id in (select unnest(array[org_a, artist_a, brand_a, fan]) from ids)), 4,
  'organizer A sees all seed memberships of festival A');
select is((select count(*)::int from public.festival_memberships where festival_id = (select fest_b from ids)), 0,
  'organizer A sees no memberships of festival B');
select lives_ok($$update public.festivals set name = 'Festival A renamed' where slug = 'festival-a'$$,
  'organizer A can update festival A');
update public.festivals set name = 'hijacked' where id = (select fest_b from ids);
select throws_ok($$update public.festivals set status = 'ACTIVE' where slug = 'festival-a'$$, '42501', null,
  'organizer cannot change lifecycle status directly');
select throws_ok(
  $$insert into public.festival_memberships (festival_id, user_id, role) values ((select fest_a from ids), (select fan from ids), 'ORGANIZER')$$,
  '42501', null, 'organizer cannot insert memberships directly (must use workflow)');
select throws_ok(
  $$select public.admin_create_festival('X', 'xxx-org', 'UTC', now(), now() + interval '1 day', '00000000-0000-4000-a000-000000000002')$$,
  '42501', null, 'organizer (non platform admin) cannot create festivals');
select is((select count(*)::int from public.audit_logs where festival_id = (select fest_b from ids)), 0,
  'organizer A cannot read festival B audit logs');
select ok((select count(*) from public.audit_logs where festival_id = (select fest_a from ids)) >= 1,
  'organizer A reads festival A audit logs');
reset role;

select is((select name from public.festivals where id = (select fest_b from ids)), 'Festival B (seed)',
  'cross-festival update by organizer A had no effect on festival B');

-- ---------------------------------------------------------------- fan / artist
select pg_temp.login((select fan from ids));
select is((select count(*)::int from public.festival_memberships), 1, 'fan sees only their own membership');
update public.festivals set name = 'fan-edit' where slug = 'festival-a';
select throws_ok($$update public.profiles set is_platform_admin = true where id = auth.uid()$$, '42501', null,
  'user cannot grant themselves platform admin');
reset role;
select isnt((select name from public.festivals where slug = 'festival-a'), 'fan-edit', 'fan cannot update festival');

-- ---------------------------------------------------------------- platform admin
select pg_temp.login((select superadmin from ids));
select lives_ok(
  $$select public.admin_create_festival('Admin Fest', 'admin-fest', 'Europe/Paris', now(), now() + interval '2 days', '00000000-0000-4000-a000-000000000003')$$,
  'platform admin can create a festival with an organizer');
reset role;

-- ---------------------------------------------------------------- invariants (as owner)
select throws_ok($$delete from public.audit_logs$$, '42501', null, 'audit_logs is append-only');
select throws_ok(
  $$update public.festival_memberships set status = 'REVOKED', revoked_at = now()
    where role = 'ORGANIZER' and festival_id = (select fest_b from ids)$$,
  '23514', null, 'cannot revoke the last active organizer of a festival');
select throws_ok(
  $$select public.admin_create_festival('Bad TZ', 'bad-tz', 'Mars/Olympus', now(), now() + interval '1 day', '00000000-0000-4000-a000-000000000002')$$,
  '22023', null, 'invalid IANA timezone is rejected');

select * from finish();
rollback;
