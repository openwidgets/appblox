-- Permit creators to prepare a new immutable candidate version for an already
-- published app without changing its currently served public version.
create or replace function public.save_creator_app_version(
  target_app_id uuid,
  source_html text,
  source_css text,
  source_js text
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  target_tenant uuid;
  next_version integer;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if source_html is null or source_css is null or source_js is null
     or octet_length(source_html) > 524288
     or octet_length(source_css) > 262144
     or octet_length(source_js) > 262144 then
    raise exception 'Editor content exceeds allowed size' using errcode = '22023';
  end if;

  select a.tenant_id, a.version + 1
    into target_tenant, next_version
  from public.apps a
  where a.id = target_app_id
    and (
      ((a.status in ('draft','review')) and a.visibility = 'private')
      or (a.status = 'published' and a.visibility = 'public')
    )
  for update;

  if target_tenant is null then
    raise exception 'Editable app not found' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.tenant_members m
    where m.tenant_id = target_tenant
      and m.user_id = actor
      and m.role in ('owner','admin','developer')
  ) then
    raise exception 'Creator access required' using errcode = '42501';
  end if;

  insert into public.app_versions(app_id, tenant_id, version, html, css, js, created_by)
  values (target_app_id, target_tenant, next_version, source_html, source_css, source_js, actor);

  update public.apps set version = next_version where id = target_app_id;
  return next_version;
end;
$$;

revoke all on function public.save_creator_app_version(uuid,text,text,text) from public;
grant execute on function public.save_creator_app_version(uuid,text,text,text) to authenticated;
