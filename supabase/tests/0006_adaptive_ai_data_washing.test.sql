-- Run with: supabase test db
begin;
select plan(8);

select ok(
  not has_table_privilege('anon', 'public.ai_privacy_audit_events', 'SELECT')
  and not has_table_privilege('authenticated', 'public.ai_privacy_audit_events', 'SELECT')
  and not has_table_privilege('authenticated', 'public.ai_privacy_audit_events', 'INSERT')
  and not has_table_privilege('authenticated', 'public.ai_privacy_audit_events', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.ai_privacy_audit_events', 'DELETE'),
  'browser roles cannot directly read or mutate privacy audit events'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.record_ai_privacy_decision(uuid,uuid,uuid,text,text,text[],text[],jsonb,text,text,text,text)',
    'EXECUTE'
  ),
  'authenticated role cannot invoke the audit writer'
);

select ok(
  has_function_privilege(
    'service_role',
    'public.record_ai_privacy_decision(uuid,uuid,uuid,text,text,text[],text[],jsonb,text,text,text,text)',
    'EXECUTE'
  ),
  'service role can invoke the server-only audit writer'
);

select ok(
  exists (
    select 1 from pg_trigger
    where tgrelid = 'public.ai_privacy_audit_events'::regclass
      and tgname = 'ai_privacy_audit_no_mutation'
      and not tgisinternal
  ),
  'append-only update/delete trigger is installed'
);

set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);
select throws_ok(
  $$select public.record_ai_privacy_decision(
    null::uuid, null::uuid, null::uuid, 'general', 'general',
    '{}'::text[], array['no_pattern_match']::text[],
    '{"email":0,"phone":0,"credential":0,"governmentId":0,"paymentCard":0}'::jsonb,
    'adaptive-wash-v1', 'allow', 'appblox', 'openai'
  )$$,
  '22023',
  'Invalid AI privacy audit metadata',
  'writer rejects malformed audit metadata before inserting a record'
);
reset role;

select ok(
  not has_function_privilege(
    'authenticated',
    'public.prevent_ai_privacy_audit_mutation()',
    'EXECUTE'
  ),
  'browser roles cannot invoke the trigger function directly'
);

-- Exercise the same trigger function with a disposable row, avoiding fixtures
-- or writes to production-shaped app/user tables.
create temporary table ai_audit_mutation_probe (id integer primary key);
create trigger ai_audit_mutation_probe_guard
before update or delete on ai_audit_mutation_probe
for each row execute function public.prevent_ai_privacy_audit_mutation();
insert into ai_audit_mutation_probe values (1);
select throws_ok(
  $q$update ai_audit_mutation_probe set id = 2 where id = 1$q$,
  '55000',
  'AI privacy audit records are append-only',
  'append-only trigger rejects updates'
);
select throws_ok(
  $q$delete from ai_audit_mutation_probe where id = 1$q$,
  '55000',
  'AI privacy audit records are append-only',
  'append-only trigger rejects deletes'
);

select * from finish();
rollback;
