-- Run with: supabase test db
begin;
select plan(8);

select ok(
  has_function_privilege('authenticated', 'public.install_public_app(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.uninstall_public_app(uuid)', 'EXECUTE'),
  'authenticated users can install and uninstall their own public apps through RPCs'
);

select ok(
  not has_function_privilege('anon', 'public.install_public_app(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.uninstall_public_app(uuid)', 'EXECUTE'),
  'anonymous users cannot install or uninstall apps'
);

select ok(
  not has_table_privilege('authenticated', 'public.app_installations', 'INSERT')
  and not has_table_privilege('authenticated', 'public.app_installations', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.app_installations', 'DELETE')
  and has_table_privilege('authenticated', 'public.app_installations', 'SELECT'),
  'users can read installation rows but cannot forge or revoke them directly'
);

select ok(
  has_function_privilege('authenticated', 'public.set_app_ai_policy(uuid,boolean,integer,integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.set_app_ai_policy(uuid,boolean,integer,integer)', 'EXECUTE'),
  'only authenticated callers can request creator AI policy changes'
);

select ok(
  has_function_privilege('authenticated',
    'public.reserve_ai_usage(uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
  and not has_function_privilege('anon',
    'public.reserve_ai_usage(uuid,uuid,text,text,text,integer,integer)', 'EXECUTE'),
  'AI usage reservation is callable by authenticated sessions only'
);

select ok(
  not has_table_privilege('authenticated', 'public.app_ai_policies', 'INSERT')
  and not has_table_privilege('authenticated', 'public.app_ai_policies', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.app_ai_policies', 'DELETE'),
  'AI policy writes are mediated by the owner/admin RPC'
);

select ok(
  exists (select 1 from pg_policies where schemaname = 'public'
    and tablename = 'app_installations' and policyname = 'users read own app installations'),
  'installation reads are protected by a per-user RLS policy'
);

select ok(
  exists (select 1 from pg_policies where schemaname = 'public'
    and tablename = 'app_ai_policies' and policyname = 'creators and installed users read app AI policy'),
  'AI policy visibility is limited to creators and installed users'
);

select * from finish();
rollback;
