-- Local development / test seed. SYNTHETIC DATA ONLY — never real people, never real biometrics.
-- All seed accounts share the password: FestivalLens-dev-2026
-- Deterministic UUIDs so tests can reference them (see tests/fixtures/seed-ids.ts).

do $$
declare
  v_password text := extensions.crypt('FestivalLens-dev-2026', extensions.gen_salt('bf'));
  v_user record;
begin
  for v_user in
    select * from (values
      ('00000000-0000-4000-a000-000000000001'::uuid, 'superadmin@festivallens.test'),
      ('00000000-0000-4000-a000-000000000002'::uuid, 'organizer.a@festivallens.test'),
      ('00000000-0000-4000-a000-000000000003'::uuid, 'organizer.b@festivallens.test'),
      ('00000000-0000-4000-a000-000000000004'::uuid, 'artist.a@festivallens.test'),
      ('00000000-0000-4000-a000-000000000005'::uuid, 'brand.a@festivallens.test'),
      ('00000000-0000-4000-a000-000000000006'::uuid, 'fan@festivallens.test')
    ) as t(id, email)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', v_user.id, 'authenticated', 'authenticated', v_user.email,
      v_password, now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), v_user.id, v_user.id::text,
      jsonb_build_object('sub', v_user.id::text, 'email', v_user.email, 'email_verified', true),
      'email', now(), now(), now()
    );
  end loop;
end;
$$;

-- Platform admin flag: only ever set from the database (ADR-002).
update public.profiles set is_platform_admin = true where id = '00000000-0000-4000-a000-000000000001';

update public.profiles set display_name = 'Super Admin' where id = '00000000-0000-4000-a000-000000000001';
update public.profiles set display_name = 'Organizer A' where id = '00000000-0000-4000-a000-000000000002';
update public.profiles set display_name = 'Organizer B' where id = '00000000-0000-4000-a000-000000000003';
update public.profiles set display_name = 'Artist A' where id = '00000000-0000-4000-a000-000000000004';
update public.profiles set display_name = 'Brand A' where id = '00000000-0000-4000-a000-000000000005';
update public.profiles set display_name = 'Fan' where id = '00000000-0000-4000-a000-000000000006';

-- Festivals are created through the trusted path (operator context: no JWT).
do $$
declare
  v_fest_a uuid;
  v_fest_b uuid;
begin
  v_fest_a := public.admin_create_festival(
    'Festival A (seed)', 'festival-a', 'Europe/Bucharest',
    '2027-07-10 12:00:00+03', '2027-07-13 06:00:00+03',
    '00000000-0000-4000-a000-000000000002', 'Synthetic festival used for local development.'
  );
  v_fest_b := public.admin_create_festival(
    'Festival B (seed)', 'festival-b', 'Europe/London',
    '2027-08-01 10:00:00+01', '2027-08-03 23:00:00+01',
    '00000000-0000-4000-a000-000000000003', 'Second synthetic festival, used for isolation tests.'
  );

  insert into public.festival_memberships (festival_id, user_id, role, granted_by) values
    (v_fest_a, '00000000-0000-4000-a000-000000000004', 'ARTIST', '00000000-0000-4000-a000-000000000002'),
    (v_fest_a, '00000000-0000-4000-a000-000000000005', 'BRAND', '00000000-0000-4000-a000-000000000002'),
    (v_fest_a, '00000000-0000-4000-a000-000000000006', 'FAN', null);

  update public.festivals set status = 'PUBLISHED' where id = v_fest_a;
end;
$$;
