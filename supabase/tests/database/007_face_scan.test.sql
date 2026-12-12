begin;
select plan(7);
select has_column('face_search_sessions', 'selfie_frames');
select col_default_is('face_search_sessions', 'selfie_frames', '1');
select ok(not has_function_privilege('authenticated',
  'public.complete_face_search_scan(uuid,jsonb,text,text,double precision)', 'execute'),
  'clients cannot commit live-scan matches');
select ok(not has_function_privilege('anon',
  'public.complete_face_search_scan(uuid,jsonb,text,text,double precision)', 'execute'),
  'anonymous SQL cannot commit live-scan matches');
select ok(has_function_privilege('service_role',
  'public.complete_face_search_scan(uuid,jsonb,text,text,double precision)', 'execute'),
  'trusted worker commits live-scan matches');
select throws_ok(
  $$select public.complete_face_search_scan(gen_random_uuid(), '[]'::jsonb, 'p', 'm', 0.5)$$,
  '22023', null, 'an empty scan is rejected');
select throws_ok(
  $$select public.complete_face_search_scan(gen_random_uuid(), '[[1],[1],[1],[1],[1],[1]]'::jsonb, 'p', 'm', 0.5)$$,
  '22023', null, 'more than five frames are rejected');
select * from finish();
rollback;
