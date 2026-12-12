-- Creator editor drafts and immutable version snapshots.
create table if not exists public.app_drafts (
  app_id uuid primary key references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  html text not null default '',
  css text not null default '',
  js text not null default '',
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint app_drafts_html_size check (octet_length(html) <= 524288),
  constraint app_drafts_css_size check (octet_length(css) <= 262144),
  constraint app_drafts_js_size check (octet_length(js) <= 262144)
);

create table if not exists public.app_versions (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  version integer not null check (version > 0),
  html text not null,
  css text not null,
  js text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (app_id, version),
  constraint app_versions_html_size check (octet_length(html) <= 524288),
  constraint app_versions_css_size check (octet_length(css) <= 262144),
  constraint app_versions_js_size check (octet_length(js) <= 262144)
);

alter table public.app_drafts enable row level security;
alter table public.app_versions enable row level security;

create policy "creator members read app drafts"
on public.app_drafts for select to authenticated
using (exists (
  select 1 from public.tenant_members m
  where m.tenant_id = app_drafts.tenant_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin','developer')
));

create policy "creator members insert app drafts"
on public.app_drafts for insert to authenticated
with check (
  updated_by = auth.uid() and exists (
    select 1 from public.tenant_members m
    where m.tenant_id = app_drafts.tenant_id
      and m.user_id = auth.uid()
      and m.role in ('owner','admin','developer')
  )
);

create policy "creator members update app drafts"
on public.app_drafts for update to authenticated
using (exists (
  select 1 from public.tenant_members m
  where m.tenant_id = app_drafts.tenant_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin','developer')
))
with check (
  updated_by = auth.uid() and exists (
    select 1 from public.tenant_members m
    where m.tenant_id = app_drafts.tenant_id
      and m.user_id = auth.uid()
      and m.role in ('owner','admin','developer')
  )
);

create policy "creator members read app versions"
on public.app_versions for select to authenticated
using (exists (
  select 1 from public.tenant_members m
  where m.tenant_id = app_versions.tenant_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin','developer','viewer')
));

create policy "creator members insert app versions"
on public.app_versions for insert to authenticated
with check (
  created_by = auth.uid() and exists (
    select 1 from public.tenant_members m
    where m.tenant_id = app_versions.tenant_id
      and m.user_id = auth.uid()
      and m.role in ('owner','admin','developer')
  )
);

revoke all on public.app_drafts from anon, authenticated;
revoke all on public.app_versions from anon, authenticated;
grant select, insert, update on public.app_drafts to authenticated;
grant select, insert on public.app_versions to authenticated;

create or replace function public.save_creator_app_version(
  target_app_id uuid,
  source_html text,
  source_css text,
  source_js text
)
returns integer
language plpgsql
security invoker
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
    and a.status = 'draft'
    and a.visibility = 'private'
  for update;

  if target_tenant is null then
    raise exception 'Private draft not found or not editable' using errcode = '42501';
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
