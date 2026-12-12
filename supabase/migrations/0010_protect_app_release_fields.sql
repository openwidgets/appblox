-- Prevent direct client writes from bypassing the release state machine.
-- SECURITY DEFINER release RPCs run as the migration owner and are allowed;
-- authenticated browser clients may create private drafts only.
create or replace function public.guard_app_release_fields()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.visibility <> 'private'
       or new.version <> 1 or new.published_version is not null
       or new.pending_version is not null then
      raise exception 'Apps must be created as private drafts' using errcode = '42501';
    end if;
  else
    if new.status is distinct from old.status
       or new.visibility is distinct from old.visibility
       or new.version is distinct from old.version
       or new.published_version is distinct from old.published_version
       or new.pending_version is distinct from old.pending_version then
      raise exception 'Release fields can only be changed by the release workflow' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists apps_release_fields_guard on public.apps;
create trigger apps_release_fields_guard
before insert or update on public.apps
for each row execute function public.guard_app_release_fields();

revoke update on public.apps from authenticated;
