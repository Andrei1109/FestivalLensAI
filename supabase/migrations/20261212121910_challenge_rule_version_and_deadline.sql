-- Keep locked historical versions intact. New rules must have a visual objective.
alter table public.challenge_versions alter column schema_version set default 2;
alter table public.challenge_templates alter column schema_version set default 2;
update public.challenge_templates set schema_version = 2;

create function private.validate_entry_rules() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(new.rules) r where r->>'type' = 'festival_context')
     or not exists (select 1 from jsonb_array_elements(new.rules) r
       where r->>'type' in ('required_product','product_held','required_logo','brand_booth','minimum_people','visual_context')
         and coalesce((r->>'required')::boolean,true)) then
    raise exception 'Missing challenge objective or obsolete festival rule' using errcode = '22023';
  end if;
  new.schema_version := 2;
  return new;
end;
$$;
create trigger validate_entry_rules before insert or update of rules on public.challenge_versions
  for each row execute function private.validate_entry_rules();

-- Enforce the upload deadline even if verification started before the window closed.
create function private.check_entry_deadline() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.location_checked_at is null or clock_timestamp() >= new.upload_expires_at then
    raise exception 'Entry expired' using errcode = '22023', hint = 'ENTRY_EXPIRED';
  end if;
  return new;
end;
$$;
create trigger check_entry_deadline before update of processing_status on public.challenge_submissions
  for each row when (old.processing_status = 'AWAITING_UPLOAD' and new.processing_status = 'QUEUED')
  execute function private.check_entry_deadline();
