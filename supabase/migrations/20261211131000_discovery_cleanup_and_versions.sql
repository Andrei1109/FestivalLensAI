alter table public.photos add column face_index_model text;
alter table public.photos add column face_index_provider text;

create table public.selfie_cleanup_tasks (
  search_id uuid primary key,
  festival_id uuid not null,
  not_before timestamptz not null
);
alter table public.selfie_cleanup_tasks enable row level security;
revoke all on public.selfie_cleanup_tasks from public, anon, authenticated;
grant select, insert, delete on public.selfie_cleanup_tasks to service_role;

create function private.queue_deleted_selfie() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.selfie_storage_key is not null then
    insert into public.selfie_cleanup_tasks(search_id, festival_id, not_before)
    values(old.id, old.festival_id, greatest(now(), old.selfie_expires_at + interval '2 hours'))
    on conflict(search_id) do nothing;
  end if;
  return old;
end;
$$;
revoke all on function private.queue_deleted_selfie() from public, anon, authenticated;
create trigger face_search_preserve_cleanup before delete on public.face_search_sessions
for each row execute function private.queue_deleted_selfie();

create function public.pending_face_photos(p_provider text, p_model text)
returns table(id uuid, festival_id uuid, updated_at timestamptz)
language sql stable set search_path = '' as $$
  select p.id, p.festival_id, p.updated_at from public.photos p
  where p.face_search_eligible and p.moderation_status = 'APPROVED'
    and p.processing_status = 'COMPLETED' and p.deleted_at is null
    and (p.face_index_status in ('PENDING','DISABLED','NOT_REQUESTED','FAILED')
      or p.face_index_model is distinct from p_model or p.face_index_provider is distinct from p_provider)
  order by p.updated_at, p.id limit 50;
$$;
revoke all on function public.pending_face_photos(text,text) from public, anon, authenticated;
grant execute on function public.pending_face_photos(text,text) to service_role;

create or replace function public.replace_photo_face_index(
  p_photo uuid, p_festival uuid, p_provider text, p_model text, p_vectors jsonb
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.photos where id = p_photo and festival_id = p_festival
    and face_search_eligible and moderation_status = 'APPROVED'
    and processing_status = 'COMPLETED' and deleted_at is null for update;
  if not found then return; end if;
  delete from public.face_index_entries where photo_id = p_photo and festival_id = p_festival;
  insert into public.face_index_entries
    (festival_id, photo_id, provider, provider_collection, provider_face_ref, model_version, embedding)
  select p_festival, p_photo, p_provider, p_festival::text, p_photo::text || ':' || n, p_model,
    (v::text)::extensions.vector
  from pg_catalog.jsonb_array_elements(p_vectors) with ordinality as items(v, n);
  update public.photos set face_index_status = 'INDEXED', face_index_provider = p_provider,
    face_index_model = p_model where id = p_photo;
end;
$$;
