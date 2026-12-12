-- Explicit creator release workflow over immutable app_versions.
-- apps.version remains the monotonically increasing snapshot sequence; published_version
-- is the independently controlled public release pointer.
alter table public.apps
  add column if not exists published_version integer;
alter table public.apps add column if not exists pending_version integer;

-- Fail closed for any legacy app marked published without a reviewed release pointer.
update public.apps set status = 'review', visibility = 'private', updated_at = now()
where status = 'published' and published_version is null;

create table if not exists public.app_release_approvals (
  app_id uuid not null references public.apps(id) on delete cascade,
  version integer not null,
  reviewed_by uuid not null references auth.users(id),
  security_reviewed boolean not null,
  privacy_reviewed boolean not null,
  content_rights_confirmed boolean not null,
  review_note text not null default '',
  reviewed_at timestamptz not null default now(),
  primary key (app_id, version),
  foreign key (app_id, version) references public.app_versions(app_id, version) on delete cascade,
  constraint app_release_review_note_size check (octet_length(review_note) <= 2000),
  constraint app_release_checks_complete check (security_reviewed and privacy_reviewed and content_rights_confirmed)
);

create table if not exists public.app_release_events (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  version integer not null,
  actor_id uuid not null references auth.users(id),
  event_type text not null check (event_type in ('submitted','approved','published','rolled_back','rejected')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint app_release_event_details_size check (octet_length(details::text) <= 4000)
);

alter table public.app_release_approvals enable row level security;
alter table public.app_release_events enable row level security;
revoke all on public.app_release_approvals, public.app_release_events from anon, authenticated;
grant select on public.app_release_approvals, public.app_release_events to authenticated;

create policy "creator members read release approvals"
on public.app_release_approvals for select to authenticated
using (exists (
  select 1 from public.apps a
  join public.tenant_members m on m.tenant_id = a.tenant_id
  where a.id = app_release_approvals.app_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin','developer','analyst')
));

create policy "creator members read release events"
on public.app_release_events for select to authenticated
using (exists (
  select 1 from public.apps a
  join public.tenant_members m on m.tenant_id = a.tenant_id
  where a.id = app_release_events.app_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin','developer','analyst')
));

-- Published snapshots are immutable. The platform creates a new version instead
-- of editing an existing snapshot; rollback changes only the release pointer.
create or replace function public.prevent_app_version_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $immutable$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'App versions are immutable' using errcode = '55000';
end;
$immutable$;

drop trigger if exists app_versions_immutable on public.app_versions;
create trigger app_versions_immutable
before update or delete on public.app_versions
for each row execute function public.prevent_app_version_mutation();

create or replace function public.submit_app_release(target_app_id uuid, target_version integer)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select a.tenant_id into tenant
  from public.apps a
  join public.tenant_members m on m.tenant_id = a.tenant_id
  where a.id = target_app_id and m.user_id = actor
    and m.role in ('owner','admin')
    and a.status in ('draft','published','review')
  for update of a;
  if tenant is null then raise exception 'App owner or admin access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.creator_tenants t where t.id = tenant and t.status = 'active') then
    raise exception 'Active creator workspace required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.app_versions v where v.app_id = target_app_id and v.version = target_version) then
    raise exception 'Immutable version not found' using errcode = '22023';
  end if;
  update public.apps set status = case when status = 'draft' then 'review' else status end,
    pending_version = target_version, updated_at = now() where id = target_app_id;
  insert into public.app_release_events(app_id, version, actor_id, event_type)
  values (target_app_id, target_version, actor, 'submitted');
end;
$$;

create or replace function public.approve_app_release(
  target_app_id uuid,
  target_version integer,
  security_reviewed boolean,
  privacy_reviewed boolean,
  content_rights_confirmed boolean,
  review_note text default ''
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if security_reviewed is distinct from true or privacy_reviewed is distinct from true
     or content_rights_confirmed is distinct from true then
    raise exception 'All release review attestations are required' using errcode = '22023';
  end if;
  if review_note is null or octet_length(review_note) > 2000 then
    raise exception 'Review note is invalid or too long' using errcode = '22023';
  end if;
  select a.tenant_id into tenant
  from public.apps a
  join public.tenant_members m on m.tenant_id = a.tenant_id
  where a.id = target_app_id and m.user_id = actor
    and m.role in ('owner','admin') and a.status in ('review','published')
    and a.pending_version = target_version
  for update of a;
  if tenant is null then raise exception 'App awaiting review and owner or admin access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.app_versions v where v.app_id = target_app_id and v.version = target_version) then
    raise exception 'Immutable version not found' using errcode = '22023';
  end if;
  insert into public.app_release_approvals(
    app_id, version, reviewed_by, security_reviewed, privacy_reviewed,
    content_rights_confirmed, review_note
  ) values (
    target_app_id, target_version, actor, true, true, true, trim(review_note)
  ) on conflict (app_id, version) do update set
    reviewed_by = excluded.reviewed_by,
    security_reviewed = excluded.security_reviewed,
    privacy_reviewed = excluded.privacy_reviewed,
    content_rights_confirmed = excluded.content_rights_confirmed,
    review_note = excluded.review_note,
    reviewed_at = now();
  insert into public.app_release_events(app_id, version, actor_id, event_type, details)
  values (target_app_id, target_version, actor, 'approved',
    jsonb_build_object('securityReviewed', true, 'privacyReviewed', true, 'contentRightsConfirmed', true));
end;
$$;

create or replace function public.publish_app_release(target_app_id uuid, target_version integer)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select a.tenant_id into tenant
  from public.apps a
  join public.tenant_members m on m.tenant_id = a.tenant_id
  where a.id = target_app_id and m.user_id = actor
    and m.role in ('owner','admin') and a.status in ('review','published')
    and a.pending_version = target_version
  for update of a;
  if tenant is null then raise exception 'App awaiting review and owner or admin access required' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.app_release_approvals r
    where r.app_id = target_app_id and r.version = target_version
      and r.security_reviewed and r.privacy_reviewed and r.content_rights_confirmed
  ) then raise exception 'This version has not passed the release review attestations' using errcode = '42501'; end if;
  update public.apps set status = 'published', visibility = 'public',
    published_version = target_version, pending_version = null, updated_at = now()
  where id = target_app_id;
  insert into public.app_release_events(app_id, version, actor_id, event_type)
  values (target_app_id, target_version, actor, 'published');
end;
$$;

create or replace function public.rollback_app_release(target_app_id uuid, target_version integer)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
  previous_version integer;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select a.tenant_id, a.published_version into tenant, previous_version
  from public.apps a
  join public.tenant_members m on m.tenant_id = a.tenant_id
  where a.id = target_app_id and m.user_id = actor
    and m.role in ('owner','admin') and a.status = 'published'
  for update of a;
  if tenant is null then raise exception 'Published app and owner or admin access required' using errcode = '42501'; end if;
  if target_version = previous_version or not exists (
    select 1 from public.app_versions v
    join public.app_release_approvals r on r.app_id = v.app_id and r.version = v.version
    where v.app_id = target_app_id and v.version = target_version
      and r.security_reviewed and r.privacy_reviewed and r.content_rights_confirmed
  ) then raise exception 'Rollback target must be a different, previously reviewed immutable release' using errcode = '22023'; end if;
  update public.apps set published_version = target_version, pending_version = null, updated_at = now() where id = target_app_id;
  insert into public.app_release_events(app_id, version, actor_id, event_type, details)
  values (target_app_id, target_version, actor, 'rolled_back',
    jsonb_build_object('previousVersion', previous_version));
end;
$$;

revoke all on function public.submit_app_release(uuid, integer) from public;
revoke all on function public.approve_app_release(uuid, integer, boolean, boolean, boolean, text) from public;
revoke all on function public.publish_app_release(uuid, integer) from public;
revoke all on function public.rollback_app_release(uuid, integer) from public;
grant execute on function public.submit_app_release(uuid, integer) to authenticated;
grant execute on function public.approve_app_release(uuid, integer, boolean, boolean, boolean, text) to authenticated;
grant execute on function public.publish_app_release(uuid, integer) to authenticated;
grant execute on function public.rollback_app_release(uuid, integer) to authenticated;

drop policy if exists "users read current public published app version" on public.app_versions;
create policy "users read current public published app version"
on public.app_versions for select to authenticated
using (exists (
  select 1 from public.apps a
  where a.id = app_versions.app_id and a.status = 'published'
    and a.visibility = 'public' and a.published_version = app_versions.version
));
