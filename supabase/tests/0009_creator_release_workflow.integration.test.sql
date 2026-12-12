begin;
select plan(15);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('91000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'release-owner@example.invalid', '', now(), now(), now()),
  ('91000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'release-admin@example.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.creator_tenants (id, name, slug, created_by, status)
values ('92000000-0000-4000-8000-000000000001', 'Release workflow tenant',
  'release-workflow-tenant', '91000000-0000-4000-8000-000000000001', 'active');

insert into public.tenant_members (tenant_id, user_id, role)
values
  ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', 'owner'),
  ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000002', 'admin');

insert into public.apps (id, tenant_id, name, slug, visibility, status, version)
values ('93000000-0000-4000-8000-000000000001',
  '92000000-0000-4000-8000-000000000001', 'Release workflow app',
  'release-workflow-app', 'private', 'draft', 1);

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '91000000-0000-4000-8000-000000000001', true);

select is(
  public.save_creator_app_version('93000000-0000-4000-8000-000000000001',
    '<main>release one</main>', 'body { color: black; }', ''),
  2,
  'first immutable source snapshot is version 2, after the initial app pointer'
);
select is(
  (select version from public.apps where id = '93000000-0000-4000-8000-000000000001'),
  1,
  'creating a source snapshot does not move the public release pointer'
);
select lives_ok(
  $$select public.request_app_release_review('93000000-0000-4000-8000-000000000001')$$,
  'creator can submit the latest immutable version for review'
);
select throws_ok(
  $$select public.publish_reviewed_app_release('93000000-0000-4000-8000-000000000001', 'self approval')$$,
  '42501', null,
  'the submitter cannot approve their own release'
);

select set_config('request.jwt.claim.sub', '91000000-0000-4000-8000-000000000002', true);
select is(
  public.publish_reviewed_app_release('93000000-0000-4000-8000-000000000001', 'Reviewed release one'),
  2,
  'a different workspace admin can approve and publish the release'
);
select is(
  (select version from public.apps where id = '93000000-0000-4000-8000-000000000001'),
  2,
  'published pointer moves only after review approval'
);
select is(
  public.save_creator_app_version('93000000-0000-4000-8000-000000000001',
    '<main>release two</main>', 'body { color: blue; }', ''),
  3,
  'published app can receive a new immutable draft snapshot without changing its live version'
);
select lives_ok(
  $$select public.request_app_release_review('93000000-0000-4000-8000-000000000001')$$,
  'new version can be submitted for a separate review'
);
select throws_ok(
  $$select public.publish_reviewed_app_release('93000000-0000-4000-8000-000000000001', 'self approval')$$,
  '42501', null,
  'the second release submitter cannot approve their own release'
);

select set_config('request.jwt.claim.sub', '91000000-0000-4000-8000-000000000001', true);
select is(
  public.publish_reviewed_app_release('93000000-0000-4000-8000-000000000001', 'Reviewed release two'),
  3,
  'workspace owner can approve a release submitted by another admin'
);

select set_config('request.jwt.claim.sub', '91000000-0000-4000-8000-000000000002', true);
select is(
  public.rollback_app_release('93000000-0000-4000-8000-000000000001', 2, 'Restore the previously approved build'),
  2,
  'owner or admin can roll back to an earlier previously released version'
);
select throws_ok(
  $$update public.apps set version = 3 where id = '93000000-0000-4000-8000-000000000001'$$,
  '42501', null,
  'direct updates cannot bypass the release pointer workflow'
);
select throws_ok(
  $$update public.app_versions set html = '<script>changed</script>' where app_id = '93000000-0000-4000-8000-000000000001' and version = 2$$,
  '42501', null,
  'clients have no update privilege on immutable source snapshots'
);
select is(
  (select count(*)::integer from public.app_release_events where app_id = '93000000-0000-4000-8000-000000000001'),
  5,
  'submission, publication, and rollback actions are recorded in append-only release history'
);

reset role;
select throws_ok(
  $$$pdate public.app_versions set html = '<script>changed</script>' where app_id = '93000000-0000-4000-8000-000000000001' and version = 2$$,
  '55000', null,
  'the database immutability trigger rejects source snapshot mutation even for privileged sessions'
);
select * from finish();
rollback;
