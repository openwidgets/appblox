begin;
select plan(20);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('12000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'release-owner@example.invalid', '', now(), now(), now()),
  ('12000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'release-outsider@example.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.creator_tenants (id, name, slug, created_by, status)
values ('22000000-0000-4000-8000-000000000001', 'Release test tenant',
  'release-test-tenant', '12000000-0000-4000-8000-000000000001', 'active');
insert into public.tenant_members (tenant_id, user_id, role)
values ('22000000-0000-4000-8000-000000000001',
  '12000000-0000-4000-8000-000000000001', 'owner');
insert into public.apps (id, tenant_id, name, slug, description, visibility, status, version)
values ('32000000-0000-4000-8000-000000000001',
  '22000000-0000-4000-8000-000000000001', 'Release test app', 'release-test-app',
  'Publication workflow fixture', 'private', 'draft', 2);
insert into public.app_versions (id, app_id, tenant_id, version, html, css, js, created_by)
values
  ('42000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000001',
   '22000000-0000-4000-8000-000000000001', 1, '<p>v1</p>', '', '', '12000000-0000-4000-8000-000000000001'),
  ('42000000-0000-4000-8000-000000000002', '32000000-0000-4000-8000-000000000001',
   '22000000-0000-4000-8000-000000000001', 2, '<p>v2</p>', '', '', '12000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select throws_ok(
  $q$ insert into public.apps(id, tenant_id, name, slug, visibility, status, version)
      values ('32000000-0000-4000-8000-000000000009',
        '22000000-0000-4000-8000-000000000001', 'Bypass attempt',
        'bypass-attempt', 'public', 'published', 1) $q$,
  '42501', 'Apps must be created as private drafts',
  'browser clients cannot create an already-published app'
);

select lives_ok(
  $q$ select public.submit_app_release('32000000-0000-4000-8000-000000000001', 1) $q$,
  'owner can submit an existing immutable version for review'
);
select is(
  (select status from public.apps where id = '32000000-0000-4000-8000-000000000001'),
  'review',
  'submission moves the app into review state'
);
select lives_ok(
  $$ select public.approve_app_release('32000000-0000-4000-8000-000000000001', 1, true, true, true, 'Previously reviewed release') $$,
  'owner can attest a prior immutable version for rollback eligibility'
);
select lives_ok(
  $q$ select public.submit_app_release('32000000-0000-4000-8000-000000000001', 2) $q$,
  'owner can submit a later candidate while preserving the published release'
);
select lives_ok(
  $q$ select public.approve_app_release('32000000-0000-4000-8000-000000000001', 2, true, true, true, 'Reviewed release') $q$,
  'owner can record all required release attestations'
);
select lives_ok(
  $$ select public.publish_app_release('32000000-0000-4000-8000-000000000001', 2) $$,
  'approved version can be published'
);
select is(
  (select published_version from public.apps where id = '32000000-0000-4000-8000-000000000001'),
  2,
  'publishing sets the independent published version pointer'
);
select is(
  public.save_creator_app_version(
    '32000000-0000-4000-8000-000000000001',
    '<main>v3</main>', '', ''
  ),
  3,
  'creator can create a new immutable candidate for a published app'
);
select lives_ok(
  $q$ select public.submit_app_release('32000000-0000-4000-8000-000000000001', 3) $q$,
  'owner can submit a later candidate while the existing release stays live'
);
select is(
  (select status from public.apps where id = '32000000-0000-4000-8000-000000000001'),
  'published',
  'reviewing an update does not unpublish the current app'
);
select is(
  (select published_version from public.apps where id = '32000000-0000-4000-8000-000000000001'),
  2,
  'the current public version remains unchanged during candidate review'
);
select lives_ok(
  $q$ select public.approve_app_release('32000000-0000-4000-8000-000000000001', 3, true, true, true, 'Reviewed update') $q$,
  'owner can attest the new candidate'
);
select lives_ok(
  $q$ select public.publish_app_release('32000000-0000-4000-8000-000000000001', 3) $q$,
  'the reviewed update can be published'
);
select is(
  (select published_version from public.apps where id = '32000000-0000-4000-8000-000000000001'),
  3,
  'publishing an update advances only the public release pointer'
);
select lives_ok(
  $q$ select public.rollback_app_release('32000000-0000-4000-8000-000000000001', 1) $q$,
  'owner can roll back to a previously reviewed immutable version'
);
select is(
  (select published_version from public.apps where id = '32000000-0000-4000-8000-000000000001'),
  1,
  'rollback changes the published pointer without changing snapshot sequence'
);
select ok(
  not has_table_privilege('authenticated', 'public.apps', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.app_versions', 'UPDATE'),
  'browser clients cannot update release pointers or immutable snapshots directly'
);
select throws_ok(
  $q$ update public.apps set status = 'published' where id = '32000000-0000-4000-8000-000000000001' $q$,
  '42501', 'permission denied for table apps',
  'browser clients cannot bypass the release state machine'
);

reset role;
select throws_ok(
  $q$ update public.app_versions set html = '<p>tampered</p>' where app_id = '32000000-0000-4000-8000-000000000001' and version = 1 $q$,
  '55000', 'App versions are immutable',
  'immutable snapshots cannot be edited in place'
);
select * from finish();
rollback;
