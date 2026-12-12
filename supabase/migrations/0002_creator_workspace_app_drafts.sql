-- Creator workspace bootstrap and app-draft authorization.
-- The SECURITY DEFINER function is intentionally narrow: it can only create
-- a tenant for the currently authenticated user and grant that user owner role.

create or replace function public.create_creator_workspace(
  workspace_name text,
  workspace_slug text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  new_tenant_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if workspace_name is null or length(trim(workspace_name)) < 2 or length(trim(workspace_name)) > 80 then
    raise exception 'Workspace name must be between 2 and 80 characters' using errcode = '22023';
  end if;

  if workspace_slug is null or workspace_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$' then
    raise exception 'Invalid workspace slug' using errcode = '22023';
  end if;

  insert into public.creator_tenants (name, slug, created_by, status)
  values (trim(workspace_name), workspace_slug, actor_id, 'active')
  returning id into new_tenant_id;

  insert into public.tenant_members (tenant_id, user_id, role)
  values (new_tenant_id, actor_id, 'owner');

  return new_tenant_id;
end;
$$;

revoke all on function public.create_creator_workspace(text, text) from public;
grant execute on function public.create_creator_workspace(text, text) to authenticated;

create policy "tenant_members_insert_owner_self"
on public.tenant_members for insert
with check (
  user_id = auth.uid()
  and role = 'owner'
  and exists (
    select 1 from public.creator_tenants t
    where t.id = tenant_id and t.created_by = auth.uid()
  )
);

create policy "apps_insert_creator_member"
on public.apps for insert
with check (
  exists (
    select 1 from public.tenant_members m
    where m.tenant_id = apps.tenant_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin', 'developer')
  )
);

create policy "apps_update_creator_admin"
on public.apps for update
using (
  exists (
    select 1 from public.tenant_members m
    where m.tenant_id = apps.tenant_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin', 'developer')
  )
)
with check (
  exists (
    select 1 from public.tenant_members m
    where m.tenant_id = apps.tenant_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin', 'developer')
  )
);

create policy "apps_delete_creator_admin"
on public.apps for delete
using (
  exists (
    select 1 from public.tenant_members m
    where m.tenant_id = apps.tenant_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  )
);
