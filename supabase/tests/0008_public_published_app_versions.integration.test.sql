-- Public published versions are visible only to authenticated users and
-- only for the current immutable version of a public published app.
-- Run after migrations 0001–0008 with: supabase test db
begin;
select plan(5);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('11000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'runtime-owner@example.invalid', '', now(), now(), now()),
  ('11000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'runtime-user@example.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.creator_tenants (id, name, slug, created_by, status)
values ('21000000-0000-4000-8000-000000000001', 'Runtime test tenant',
  'runtime-test-tenant', '11000000-0000-4000-8000-000000000001', 'active');

insert into public.tenant_members (tenant_id, user_id, role)
values ('21000000-0000-4000-8000-000000000001',
  '11000000-0000-4000-8000-000000000001', 'owner');

insert into public.apps (id, tenant_id, name, slug, description, visibility, status, version, published_version)
values
  ('31000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001',
   'Runtime public app', 'runtime-public-app', 'Current published version fixture', 'public', 'published', 2, 2),
  ('31000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000001',
   'Runtime private draft', 'runtime-private-draft', 'Private version fixture', 'private', 'draft', 1, null);

insert into public.app_versions (id, app_id, tenant_id, version, html, css, js, created_by)
values
  ('41000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001',
   '21000000-0000-4000-8000-000000000001', 1, '<p>old</p>', '', '', '11000000-0000-4000-8000-000000000001'),
  ('41000000-0000-4000-8000-000000000002', '31000000-0000-4000-8000-000000000001',
   '21000000-0000-4000-8000-000000000001', 2, '<p>current</p>', '', '', '11000000-0000-4000-8000-000000000001'),
  ('41000000-0000-4000-8000-000000000003', '31000000-0000-4000-8000-000000000002',
   '21000000-0000-4000-8000-000000000001', 1, '<p>private</p>', '', '', '11000000-0000-4000-8000-000000000001');

select ok(
  has_table_privilege('authenticated', 'public.app_versions', 'SELECT')
  and not has_table_privilege('anon', 'public.app_versions', 'SELECT'),
  'only authenticated users have table-level read access to immutable versions'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select ok(
  public.install_public_app('31000000-0000-4000-8000-000000000001') is not null,
  'test user installs the public published app'
);

select is(
  (select count(*)::integer from public.app_versions where app_id = '31000000-0000-4000-8000-000000000001'),
  1,
  'installed user can read only the current published immutable version'
);

select is(
  (select count(*)::integer from public.app_versions where app_id = '31000000-0000-4000-8000-000000000002'),
  0,
  'installed user cannot read private draft version content'
);

reset role;
select ok(
  exists (select 1 from pg_policies where schemaname = 'public'
    and tablename = 'app_versions'
    and policyname = 'users read current public published app version'),
  'current-public-version access is enforced by a dedicated RLS policy'
);

select * from finish();
rollback;
