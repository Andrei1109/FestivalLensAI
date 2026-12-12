begin;
select plan(6);
select has_column('photos', 'face_search_eligible');
select has_column('face_index_entries', 'embedding');
select has_column('face_search_sessions', 'selfie_expires_at');
select ok(not has_function_privilege('authenticated',
  'public.complete_face_search(uuid,extensions.vector,text,text,double precision)', 'execute'),
  'clients cannot commit biometric matches');
select ok(not has_function_privilege('anon',
  'public.create_face_search(uuid,uuid,uuid,boolean,text,timestamptz,timestamptz)', 'execute'),
  'anonymous SQL cannot create consented sessions');
select ok(has_function_privilege('service_role',
  'public.replace_photo_face_index(uuid,uuid,text,text,jsonb)', 'execute'),
  'trusted worker can replace eligible indexes');
select * from finish();
rollback;
