-- Controlled immutable release workflow: submit, independently approve/publish, and rollback.
drop policy if exists "apps_insert_creator_member" on public.apps;
create policy "apps_insert_private_draft_only"
on public.apps for insert to authenticated
with check (
  status = 'draft' and visibility = 'private' and version = 1
  and exists (
    select 1 from public.tenant_members m
    where m.tenant_id = apps.tenant_id and m.user_id = auth.uid()
      and m.role in ('owner','admin','developer')
  )
);

create table if not exists public.app_release_reviews (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  version integer not null check (version > 0),
  artifact_sha256 text not null check (artifact_sha256 ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('pending','rejected','published')),
  submitted_by uuid not null references auth.users(id),
  reviewed_by uuid references auth.users(id),
  review_notes text not null default '',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists app_release_reviews_app_created_idx
  on public.app_release_reviews(app_id, created_at desc);
create unique index if not exists app_release_reviews_one_pending_idx
  on public.app_release_reviews(app_id) where status = 'pending';

create table if not exists public.app_release_events (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  version integer not null,
  event_type text not null check (event_type in ('submitted','published','rolled_back','rejected')),
  artifact_sha256 text not null check (artifact_sha256 ~ '^[a-f0-9]{64}$'),
  actor_id uuid not null references auth.users(id),
  review_id uuid references public.app_release_reviews(id),
  reason text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists app_release_events_app_created_idx
  on public.app_release_events(app_id, created_at desc);

alter table public.app_release_reviews enable row level security;
alter table public.app_release_events enable row level security;
revoke all on public.app_release_reviews, public.app_release_events from anon, authenticated;
-- Authenticated creators may edit descriptive metadata, never the release pointer.
revoke update on public.apps from public, anon, authenticated;
grant update (name, description, slug, updated_at) on public.apps to authenticated;
grant select on public.app_release_reviews, public.app_release_events to authenticated;
create policy "creator members read release reviews"
on public.app_release_reviews for select to authenticated
using (exists (
  select 1 from public.tenant_members m where m.tenant_id = app_release_reviews.tenant_id
    and m.user_id = auth.uid() and m.role in ('owner','admin','developer','analyst')
));
create policy "creator members read release events"
on public.app_release_events for select to authenticated
using (exists (
  select 1 from public.tenant_members m where m.tenant_id = app_release_events.tenant_id
    and m.user_id = auth.uid() and m.role in ('owner','admin','developer','analyst')
));

create or replace function public.prevent_release_history_mutation()
returns trigger language plpgsql
set search_path = pg_catalog, public, extensions, pg_temp
as $$
begin
  raise exception 'Release history is append-only' using errcode = '55000';
end;
$$;
revoke all on function public.prevent_release_history_mutation() from public, anon, authenticated;
create trigger app_release_events_no_mutation
before update or delete on public.app_release_events
for each row execute function public.prevent_release_history_mutation();

-- Published version source is immutable; releases always point at an existing snapshot.
drop trigger if exists app_versions_no_mutation on public.app_versions;
create trigger app_versions_no_mutation
before update or delete on public.app_versions
for each row execute function public.prevent_release_history_mutation();

create or replace function public.guard_app_release_pointer()
returns trigger language plpgsql
set search_path = pg_catalog, public, extensions, pg_temp
as $$
begin
  if new.status is distinct from old.status
     or new.visibility is distinct from old.visibility
     or new.version is distinct from old.version then
    if current_user <> (
      select pg_get_userbyid(p.proowner) from pg_catalog.pg_proc p
      where p.oid = 'public.publish_reviewed_app_release(uuid,text)'::regprocedure
    ) then
      raise exception 'App release fields can only be changed by release workflow' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_app_release_pointer() from public, anon, authenticated;
drop trigger if exists apps_guard_release_pointer on public.apps;
create trigger apps_guard_release_pointer
before update on public.apps
for each row execute function public.guard_app_release_pointer();

-- Version numbers are allocated independently of the currently published pointer.
-- A new draft build must never move the public app to an unreviewed version.
create or replace function public.save_creator_app_version(
  target_app_id uuid, source_html text, source_css text, source_js text
)
returns integer language plpgsql security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare actor uuid := auth.uid(); target_tenant uuid; next_version integer;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if source_html is null or source_css is null or source_js is null
     or octet_length(source_html) > 524288
     or octet_length(source_css) > 262144
     or octet_length(source_js) > 262144 then
    raise exception 'Editor content exceeds allowed size' using errcode = '22023';
  end if;
  select a.tenant_id into target_tenant from public.apps a
   where a.id = target_app_id and a.status in ('draft','published') for update;
  if target_tenant is null or not exists (
    select 1 from public.tenant_members m where m.tenant_id = target_tenant
      and m.user_id = actor and m.role in ('owner','admin','developer')
  ) then raise exception 'Creator access required' using errcode = '42501'; end if;
  select greatest(coalesce(max(v.version), 0), (select a.version from public.apps a where a.id = target_app_id)) + 1
    into next_version from public.app_versions v where v.app_id = target_app_id;
  insert into public.app_versions(app_id, tenant_id, version, html, css, js, created_by)
  values (target_app_id, target_tenant, next_version, source_html, source_css, source_js, actor);
  return next_version;
end;
$$;
revoke all on function public.save_creator_app_version(uuid,text,text,text) from public;
grant execute on function public.save_creator_app_version(uuid,text,text,text) to authenticated;

create or replace function public.request_app_release_review(target_app_id uuid)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare actor uuid := auth.uid(); target_tenant uuid; target_version integer;
  source_html text; source_css text; source_js text; artifact_digest text; review_id uuid;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select a.tenant_id, a.version into target_tenant, target_version
    from public.apps a where a.id = target_app_id and a.status in ('draft','published') for update;
  if target_tenant is null or not exists (
    select 1 from public.tenant_members m where m.tenant_id = target_tenant
      and m.user_id = actor and m.role in ('owner','admin','developer')
  ) then raise exception 'Creator access required' using errcode = '42501'; end if;
  select v.html, v.css, v.js into source_html, source_css, source_js
    from public.app_versions v where v.app_id = target_app_id
    order by v.version desc limit 1;
  if source_html is null then raise exception 'Create an immutable version before requesting review' using errcode = '22023'; end if;
  select max(v.version) into target_version from public.app_versions v where v.app_id = target_app_id;
  if target_version <= (select a.version from public.apps a where a.id = target_app_id) then
    raise exception 'No unpublished version is available for review' using errcode = '22023';
  end if;
  artifact_digest := encode(digest(convert_to(source_html, 'UTF8') || decode('00','hex') || convert_to(source_css, 'UTF8') || decode('00','hex') || convert_to(source_js, 'UTF8'), 'sha256'), 'hex');
  insert into public.app_release_reviews(app_id, tenant_id, version, artifact_sha256, status, submitted_by)
  values (target_app_id, target_tenant, target_version, artifact_digest, 'pending', actor)
  returning id into review_id;
  insert into public.app_release_events(app_id, tenant_id, version, event_type, artifact_sha256, actor_id, review_id)
  values (target_app_id, target_tenant, target_version, 'submitted', artifact_digest, actor, review_id);
  return review_id;
end;
$$;

create or replace function public.publish_reviewed_app_release(target_app_id uuid, reviewer_notes text default '')
returns integer language plpgsql security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare actor uuid := auth.uid(); target_tenant uuid; review public.app_release_reviews%rowtype;
  current_status text; artifact_digest text;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select a.tenant_id, a.status into target_tenant, current_status
    from public.apps a where a.id = target_app_id for update;
  if target_tenant is null or current_status not in ('draft','published') then
    raise exception 'App is not eligible for publication' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.tenant_members m where m.tenant_id = target_tenant
      and m.user_id = actor and m.role in ('owner','admin')
  ) then raise exception 'App owner or admin review access required' using errcode = '42501'; end if;
  select * into review from public.app_release_reviews r
    where r.app_id = target_app_id and r.status = 'pending'
    order by r.created_at desc limit 1 for update;
  if review.id is null then raise exception 'No pending release review' using errcode = 'P0002'; end if;
  if review.submitted_by = actor then
    raise exception 'A different owner or admin must approve this release' using errcode = '42501';
  end if;
  select encode(digest(convert_to(v.html, 'UTF8') || decode('00','hex') || convert_to(v.css, 'UTF8') || decode('00','hex') || convert_to(v.js, 'UTF8'), 'sha256'), 'hex')
    into artifact_digest from public.app_versions v
    where v.app_id = target_app_id and v.version = review.version and v.tenant_id = target_tenant;
  if artifact_digest is null or artifact_digest <> review.artifact_sha256 then
    raise exception 'Release artifact integrity check failed' using errcode = '55000';
  end if;
  if review.version <> (select max(v.version) from public.app_versions v where v.app_id = target_app_id) then
    raise exception 'A newer version exists; submit the latest version for review' using errcode = '40001';
  end if;
   update public.apps set status = 'published', visibility = 'public', version = review.version,
    updated_at = now() where id = target_app_id;
  update public.app_release_reviews set status = 'published', reviewed_by = actor,
    review_notes = left(coalesce(reviewer_notes,''), 2000), reviewed_at = now()
    where id = review.id;
  insert into public.app_release_events(app_id, tenant_id, version, event_type, artifact_sha256, actor_id, review_id)
  values (target_app_id, target_tenant, review.version, 'published', artifact_digest, actor, review.id);
  return review.version;
end;
$$;

create or replace function public.reject_app_release_review(target_app_id uuid, reviewer_notes text)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare actor uuid := auth.uid(); target_tenant uuid; review public.app_release_reviews%rowtype;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select a.tenant_id into target_tenant from public.apps a where a.id = target_app_id for update;
  if target_tenant is null or not exists (
    select 1 from public.tenant_members m where m.tenant_id = target_tenant
      and m.user_id = actor and m.role in ('owner','admin')
  ) then raise exception 'App owner or admin review access required' using errcode = '42501'; end if;
  select * into review from public.app_release_reviews r
    where r.app_id = target_app_id and r.status = 'pending'
    order by r.created_at desc limit 1 for update;
  if review.id is null then raise exception 'No pending release review' using errcode = 'P0002'; end if;
  if review.submitted_by = actor then raise exception 'A different owner or admin must review this release' using errcode = '42501'; end if;
  update public.app_release_reviews set status = 'rejected', reviewed_by = actor,
    review_notes = left(coalesce(reviewer_notes,''), 2000), reviewed_at = now() where id = review.id;
  insert into public.app_release_events(app_id, tenant_id, version, event_type, artifact_sha256, actor_id, review_id)
  values (target_app_id, target_tenant, review.version, 'rejected', review.artifact_sha256, actor, review.id);
  return true;
end;
$$;

create or replace function public.rollback_app_release(target_app_id uuid, target_version integer, rollback_reason text)
returns integer language plpgsql security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare actor uuid := auth.uid(); target_tenant uuid; current_version integer;
  target_digest text; source_html text; source_css text; source_js text;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if length(trim(coalesce(rollback_reason,''))) < 8 or length(rollback_reason) > 1000 then
    raise exception 'Provide a rollback reason between 8 and 1000 characters' using errcode = '22023';
  end if;
  select a.tenant_id, a.version into target_tenant, current_version
    from public.apps a where a.id = target_app_id and a.status = 'published' for update;
  if target_tenant is null or not exists (
    select 1 from public.tenant_members m where m.tenant_id = target_tenant
      and m.user_id = actor and m.role in ('owner','admin')
  ) then raise exception 'App owner or admin rollback access required' using errcode = '42501'; end if;
  if target_version >= current_version then raise exception 'Rollback target must be an earlier published version' using errcode = '22023'; end if;
  if not exists (select 1 from public.app_release_events e
    where e.app_id = target_app_id and e.version = target_version and e.event_type in ('published','rolled_back')) then
    raise exception 'Rollback target was never released' using errcode = '22023';
  end if;
  select v.html, v.css, v.js into source_html, source_css, source_js
    from public.app_versions v where v.app_id = target_app_id and v.version = target_version;
  if source_html is null then raise exception 'Rollback version not found' using errcode = 'P0002'; end if;
  target_digest := encode(digest(convert_to(source_html, 'UTF8') || decode('00','hex') || convert_to(source_css, 'UTF8') || decode('00','hex') || convert_to(source_js, 'UTF8'), 'sha256'), 'hex');
   update public.apps set version = target_version, updated_at = now() where id = target_app_id;
  insert into public.app_release_events(app_id, tenant_id, version, event_type, artifact_sha256, actor_id, reason)
  values (target_app_id, target_tenant, target_version, 'rolled_back', target_digest, actor, trim(rollback_reason));
  return target_version;
end;
$$;

revoke all on function public.request_app_release_review(uuid) from public, anon;
revoke all on function public.publish_reviewed_app_release(uuid,text) from public, anon;
revoke all on function public.reject_app_release_review(uuid,text) from public, anon;
revoke all on function public.rollback_app_release(uuid,integer,text) from public, anon;
grant execute on function public.request_app_release_review(uuid) to authenticated;
grant execute on function public.publish_reviewed_app_release(uuid,text) to authenticated;
grant execute on function public.reject_app_release_review(uuid,text) to authenticated;
grant execute on function public.rollback_app_release(uuid,integer,text) to authenticated;
