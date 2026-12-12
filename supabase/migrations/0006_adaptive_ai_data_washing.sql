-- Privacy-safe, append-only metadata for AI gateway washing decisions.
-- No prompt text, response text, matched values, credentials, or raw identifiers.
create table if not exists public.ai_privacy_audit_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  app_id uuid not null references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose_code text not null check (purpose_code = 'ai_external_processing'),
  declared_classification text not null check (declared_classification in ('general','personal','sensitive')),
  effective_classification text not null check (effective_classification in ('general','personal','sensitive')),
  detected_categories text[] not null default '{}',
  transformations text[] not null default '{}',
  redaction_counts jsonb not null default '{}'::jsonb,
  policy_version text not null,
  decision text not null check (decision in ('allow','block')),
  payer_source text not null check (payer_source in ('appblox','user_byok','creator_byok')),
  provider text not null check (provider in ('openai','anthropic')),
  created_at timestamptz not null default now()
);
create index if not exists ai_privacy_audit_user_app_created_idx on public.ai_privacy_audit_events (user_id, app_id, created_at desc);
alter table public.ai_privacy_audit_events enable row level security;
revoke all on table public.ai_privacy_audit_events from anon, authenticated;

-- Prevent accidental mutation even by future code paths that gain table privileges.
create or replace function public.prevent_ai_privacy_audit_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $audit_guard$
begin
  raise exception 'AI privacy audit records are append-only' using errcode = '55000';
end;
$audit_guard$;
revoke all on function public.prevent_ai_privacy_audit_mutation() from public, anon, authenticated;
drop trigger if exists ai_privacy_audit_no_mutation on public.ai_privacy_audit_events;
create trigger ai_privacy_audit_no_mutation
before update or delete on public.ai_privacy_audit_events
for each row execute function public.prevent_ai_privacy_audit_mutation();

-- Validate the exact redaction-counter object without relying on PostgreSQL
-- versions that lack jsonb_object_length.
create or replace function public.is_valid_ai_redaction_counts(target jsonb)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, public, pg_temp
as $counter_check$
declare
  item record;
  numeric_value numeric;
  required_keys text[] := array['email','phone','credential','governmentId','paymentCard'];
begin
  if target is null or jsonb_typeof(target) <> 'object' then return false; end if;
  if not (target ?& required_keys) or (target - required_keys) <> '{}'::jsonb then return false; end if;
  for item in select key, value from jsonb_each(target) loop
    if jsonb_typeof(item.value) <> 'number' then return false; end if;
    numeric_value := (item.value #>> '{}')::numeric;
    if numeric_value < 0 or numeric_value <> trunc(numeric_value) then return false; end if;
  end loop;
  return true;
exception when others then
  return false;
end;
$counter_check$;
revoke all on function public.is_valid_ai_redaction_counts(jsonb) from public, anon, authenticated;

-- This writer is intentionally service-role-only. The application server first
-- authenticates the end user and verifies creator membership using that user's
-- session, then supplies the verified user ID to this private server-side RPC.
-- Never expose the service-role key to browser/runtime code.
create or replace function public.record_ai_privacy_decision(
  target_request_id uuid, target_app_id uuid, target_user_id uuid,
  target_declared_classification text, target_effective_classification text,
  target_detected_categories text[], target_transformations text[],
  target_redaction_counts jsonb, target_policy_version text,
  target_decision text, target_payer_source text, target_provider text
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare tenant uuid; audit_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Server-side audit writer required' using errcode = '42501';
  end if;
  if target_request_id is null or target_user_id is null
     or target_declared_classification not in ('general','personal','sensitive')
     or target_effective_classification not in ('general','personal','sensitive')
     or target_decision not in ('allow','block')
     or target_payer_source not in ('appblox','user_byok','creator_byok')
     or target_provider not in ('openai','anthropic')
     or target_policy_version <> 'adaptive-wash-v1'
     or coalesce(cardinality(target_detected_categories),0) > 12
     or coalesce(cardinality(target_transformations),0) > 12
     or coalesce(target_detected_categories, '{}'::text[]) <@ array[
       'payment_card','health','financial_account','government_identifier',
       'email','phone','credential'
     ]::text[] is not true
     or coalesce(target_transformations, '{}'::text[]) <@ array[
       'email_redaction','phone_redaction','credential_redaction',
       'government_id_redaction','no_pattern_match'
     ]::text[] is not true
     or not public.is_valid_ai_redaction_counts(target_redaction_counts)
     or octet_length(target_redaction_counts::text) > 2048 then
    raise exception 'Invalid AI privacy audit metadata' using errcode = '22023';
  end if;
  select a.tenant_id into tenant from public.apps a
   where a.id = target_app_id and a.status in ('draft','published') for share;
  if tenant is null or not exists (
    select 1 from public.tenant_members m where m.tenant_id = tenant and m.user_id = target_user_id
      and m.role in ('owner','admin','developer')
  ) then raise exception 'Creator access required for this app' using errcode = '42501'; end if;
  insert into public.ai_privacy_audit_events (
    request_id, app_id, tenant_id, user_id, purpose_code, declared_classification,
    effective_classification, detected_categories, transformations, redaction_counts,
    policy_version, decision, payer_source, provider
  ) values (
    target_request_id, target_app_id, tenant, target_user_id, 'ai_external_processing',
    target_declared_classification, target_effective_classification,
    coalesce(target_detected_categories,'{}'), coalesce(target_transformations,'{}'),
    target_redaction_counts, target_policy_version, target_decision, target_payer_source, target_provider
  ) returning id into audit_id;
  return audit_id;
end;
$$;
revoke all on function public.record_ai_privacy_decision(uuid,uuid,uuid,text,text,text[],text[],jsonb,text,text,text,text) from public, anon, authenticated;
grant execute on function public.record_ai_privacy_decision(uuid,uuid,uuid,text,text,text[],text[],jsonb,text,text,text,text) to service_role;
