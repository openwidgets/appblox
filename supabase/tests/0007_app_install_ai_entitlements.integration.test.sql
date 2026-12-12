-- Integration scenario for a disposable Supabase test database.
-- Run after migrations 0001–0007 with: supabase test db
begin;
select plan(10);

-- Minimal isolated fixtures; all writes roll back at the end of this test.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'appblox-entitlement-owner@example.invalid', '', now(), now(), now()),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'appblox-entitlement-user@example.invalid', '', now(), now(), now()),
  ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'appblox-entitlement-outsider@example.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.creator_tenants (id, name, slug, created_by, status)
values ('20000000-0000-4000-8000-000000000001', 'Entitlement test tenant',
  'entitlement-test-tenant', '10000000-0000-4000-8000-000000000001', 'active');

insert into public.tenant_members (tenant_id, user_id, role)
values ('20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001', 'owner');

insert into public.apps (id, tenant_id, name, slug, description, visibility, status, version)
values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
   'Entitlement test public app', 'entitlement-test-public', 'Disposable pgTAP fixture', 'public', 'published', 1),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001',
   'Entitlement test private draft', 'entitlement-test-private', 'Disposable pgTAP fixture', 'private', 'draft', 1);

-- Owner enables AI with a one-request daily limit.
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select ok(
  public.set_app_ai_policy('30000000-0000-4000-8000-000000000001', true, 1, 512),
  'creator owner can enable AI and set per-user request/output limits'
);

-- An unrelated signed-in user cannot change creator policy.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select throws_ok(
  $$select public.set_app_ai_policy('30000000-0000-4000-8000-000000000001', false, 1, 512)$$,
  '42501', 'App owner or admin access required',
  'unrelated user cannot change the app AI policy'
);

-- End user installs the published public app through the authenticated RPC.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select ok(
  public.install_public_app('30000000-0000-4000-8000-000000000001') is not null,
  'end user can install a published public app'
);

select throws_ok(
  $$select public.install_public_app('30000000-0000-4000-8000-000000000002')$$,
  'P0002', 'Published public app not found',
  'end user cannot install a private draft'
);

-- First AI reservation succeeds; the second is rejected by the creator's
-- one-request daily limit for this user and app.
select ok(
  public.reserve_ai_usage(
    '30000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    'appblox', 'openai', 'test-model', 128, 100
  ) is not null,
  'installed end user can reserve AI usage within app policy'
);

select throws_ok(
  $$select public.reserve_ai_usage(
    '30000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000002',
    'appblox', 'openai', 'test-model', 128, 100
  )$$,
  '54000', 'Daily AI allowance reached for this app',
  'per-user daily request limit is enforced atomically'
);

select ok(
  public.uninstall_public_app('30000000-0000-4000-8000-000000000001'),
  'end user can revoke their own app installation'
);

select throws_ok(
  $$select public.reserve_ai_usage(
    '30000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000003',
    'appblox', 'openai', 'test-model', 128, 100
  )$$,
  '42501', 'Active app installation required',
  'revoked installation no longer authorizes new AI usage'
);

reset role;

select ok(
  not exists (
    select 1 from public.app_installations
    where app_id = '30000000-0000-4000-8000-000000000001'
      and user_id = '10000000-0000-4000-8000-000000000002'
      and revoked_at is null
  ),
  'revocation is persisted in the installation ledger'
);

select ok(
  (select enabled and daily_requests_per_user = 1 and max_output_tokens = 512
   from public.app_ai_policies where app_id = '30000000-0000-4000-8000-000000000001'),
  'creator policy values persist in the database'
);

select * from finish();
rollback;
