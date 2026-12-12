-- End-user installation entitlement and creator-controlled AI access policy.
-- Installation is explicit: authentication alone never grants app access.
create table if not exists public.app_installations (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  installed_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (app_id, user_id)
);
create index if not exists app_installations_user_active_idx
  on public.app_installations (user_id, app_id) where revoked_at is null;
alter table public.app_installations enable row level security;
revoke all on public.app_installations from anon, authenticated;
grant select on public.app_installations to authenticated;
create policy "users read own app installations"
on public.app_installations for select to authenticated
using (user_id = auth.uid());

create table if not exists public.app_ai_policies (
  app_id uuid primary key references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  enabled boolean not null default false,
  daily_requests_per_user integer not null default 10 check (daily_requests_per_user between 1 and 100),
  max_output_tokens integer not null default 1024 check (max_output_tokens between 1 and 2048),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.app_ai_policies enable row level security;
revoke all on public.app_ai_policies from anon, authenticated;
grant select on public.app_ai_policies to authenticated;
create policy "creators and installed users read app AI policy"
on public.app_ai_policies for select to authenticated
using (
  exists (select 1 from public.tenant_members m
    where m.tenant_id = app_ai_policies.tenant_id and m.user_id = auth.uid()
      and m.role in ('owner','admin','developer','viewer'))
  or exists (select 1 from public.app_installations i
    where i.app_id = app_ai_policies.app_id and i.user_id = auth.uid()
      and i.revoked_at is null)
);

create or replace function public.install_public_app(target_app_id uuid)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare actor uuid := auth.uid(); tenant uuid; installation_id uuid;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select a.tenant_id into tenant from public.apps a
   where a.id = target_app_id and a.status = 'published' and a.visibility = 'public'
   for share;
  if tenant is null then raise exception 'Published public app not found' using errcode = 'P0002'; end if;
  insert into public.app_installations(app_id, tenant_id, user_id, installed_at, revoked_at)
  values (target_app_id, tenant, actor, now(), null)
  on conflict (app_id, user_id) do update
    set tenant_id = excluded.tenant_id, installed_at = now(), revoked_at = null
  returning id into installation_id;
  return installation_id;
end;
$$;

create or replace function public.uninstall_public_app(target_app_id uuid)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.app_installations set revoked_at = now()
   where app_id = target_app_id and user_id = actor and revoked_at is null;
  return found;
end;
$$;

create or replace function public.set_app_ai_policy(
  target_app_id uuid, target_enabled boolean,
  target_daily_requests integer default 10,
  target_max_output_tokens integer default 1024
)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare actor uuid := auth.uid(); tenant uuid;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if target_enabled is null or target_daily_requests not between 1 and 100
     or target_max_output_tokens not between 1 and 2048 then
    raise exception 'Invalid app AI policy' using errcode = '22023';
  end if;
  select a.tenant_id into tenant from public.apps a where a.id = target_app_id for update;
  if tenant is null or not exists (
    select 1 from public.tenant_members m where m.tenant_id = tenant
      and m.user_id = actor and m.role in ('owner','admin')
  ) then raise exception 'App owner or admin access required' using errcode = '42501'; end if;
  insert into public.app_ai_policies(app_id, tenant_id, enabled, daily_requests_per_user,
    max_output_tokens, updated_by, updated_at)
  values (target_app_id, tenant, target_enabled, target_daily_requests,
    target_max_output_tokens, actor, now())
  on conflict (app_id) do update set enabled = excluded.enabled,
    daily_requests_per_user = excluded.daily_requests_per_user,
    max_output_tokens = excluded.max_output_tokens,
    updated_by = actor, updated_at = now();
  return true;
end;
$$;

revoke all on function public.install_public_app(uuid) from public, anon;
revoke all on function public.uninstall_public_app(uuid) from public, anon;
revoke all on function public.set_app_ai_policy(uuid,boolean,integer,integer) from public, anon;
grant execute on function public.install_public_app(uuid) to authenticated;
grant execute on function public.uninstall_public_app(uuid) to authenticated;
grant execute on function public.set_app_ai_policy(uuid,boolean,integer,integer) to authenticated;

-- Replace usage reservation: creators can test their own drafts; end users must
-- have an active installation of a published public app with creator-enabled AI.
create or replace function public.reserve_ai_usage(
  target_app_id uuid, target_request_id uuid, target_payer_source text,
  target_provider text, target_model text, target_output_tokens integer, target_input_chars integer
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare actor uuid := auth.uid(); tenant uuid; app_status text; app_visibility text;
  is_creator boolean; ai_policy public.app_ai_policies%rowtype;
  reservation_id uuid; daily_calls integer; daily_output integer; daily_chars integer;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if target_payer_source <> 'appblox' or target_provider not in ('openai','anthropic')
     or target_output_tokens not between 1 and 2048 or target_input_chars not between 1 and 24000
     or target_model is null or length(target_model) > 128 then
    raise exception 'Invalid AI usage reservation' using errcode = '22023';
  end if;
  select a.tenant_id, a.status, a.visibility into tenant, app_status, app_visibility
  from public.apps a where a.id = target_app_id for share;
  if tenant is null then raise exception 'App not found' using errcode = 'P0002'; end if;
  select exists (select 1 from public.tenant_members m where m.tenant_id = tenant
    and m.user_id = actor and m.role in ('owner','admin','developer')) into is_creator;
  if not is_creator then
    if app_status <> 'published' or app_visibility <> 'public'
       or not exists (select 1 from public.app_installations i where i.app_id = target_app_id
          and i.user_id = actor and i.tenant_id = tenant and i.revoked_at is null)
    then raise exception 'Active app installation required' using errcode = '42501'; end if;
  end if;
  select * into ai_policy from public.app_ai_policies p where p.app_id = target_app_id and p.tenant_id = tenant;
  if not found or not ai_policy.enabled then raise exception 'AI is not enabled for this app' using errcode = '42501'; end if;
  if target_output_tokens > ai_policy.max_output_tokens then
    raise exception 'Requested output exceeds app AI policy' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':' || target_app_id::text || ':' || current_date::text, 0));
  select count(*)::integer, coalesce(sum(reserved_output_tokens),0)::integer,
    coalesce(sum(input_chars),0)::integer into daily_calls, daily_output, daily_chars
  from public.ai_usage_events where user_id = actor and app_id = target_app_id
    and created_at >= date_trunc('day', now());
  if daily_calls >= ai_policy.daily_requests_per_user or daily_output + target_output_tokens > 30000
     or daily_chars + target_input_chars > 300000 then
    raise exception 'Daily AI allowance reached for this app' using errcode = '54000';
  end if;
  insert into public.ai_usage_events(request_id, app_id, tenant_id, user_id, payer_source, provider, model,
    status, reserved_output_tokens, input_chars)
  values (target_request_id, target_app_id, tenant, actor, target_payer_source, target_provider, target_model,
    'reserved', target_output_tokens, target_input_chars) returning id into reservation_id;
  return reservation_id;
end;
$$;
revoke all on function public.reserve_ai_usage(uuid,uuid,text,text,text,integer,integer) from public, anon;
grant execute on function public.reserve_ai_usage(uuid,uuid,text,text,text,integer,integer) to authenticated;

-- Audit writer accepts creator test traffic or properly installed end-user traffic.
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
declare tenant uuid; app_status text; app_visibility text; is_creator boolean; policy_enabled boolean := false;
  audit_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Server-side audit writer required' using errcode = '42501';
  end if;
  if target_request_id is null or target_user_id is null
     or target_declared_classification not in ('general','personal','sensitive')
     or target_effective_classification not in ('general','personal','sensitive')
     or target_decision not in ('allow','block') or target_payer_source <> 'appblox'
     or target_provider not in ('openai','anthropic') or target_policy_version <> 'adaptive-wash-v1'
     or coalesce(cardinality(target_detected_categories),0) > 12
     or coalesce(cardinality(target_transformations),0) > 12
     or coalesce(target_detected_categories, '{}'::text[]) <@ array[
       'payment_card','health','financial_account','government_identifier','email','phone','credential'
     ]::text[] is not true
     or coalesce(target_transformations, '{}'::text[]) <@ array[
       'email_redaction','phone_redaction','credential_redaction','government_id_redaction','no_pattern_match'
     ]::text[] is not true
     or target_redaction_counts is null or jsonb_typeof(target_redaction_counts) <> 'object'
     or not (target_redaction_counts ?& array['email','phone','credential','governmentId','paymentCard']::text[])
     or (target_redaction_counts - array['email','phone','credential','governmentId','paymentCard']::text[]) <> '{}'::jsonb
     or exists (
       select 1
       from jsonb_each(case when jsonb_typeof(target_redaction_counts) = 'object'
                            then target_redaction_counts else '{}'::jsonb end) e
       where case when jsonb_typeof(e.value) = 'number'
         then (e.value #>> '{}')::numeric < 0
           or (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)
         else true end
     )
     or octet_length(target_redaction_counts::text) > 2048 then
    raise exception 'Invalid AI privacy audit metadata' using errcode = '22023';
  end if;
  select a.tenant_id, a.status, a.visibility into tenant, app_status, app_visibility
    from public.apps a where a.id = target_app_id for share;
  select exists (select 1 from public.tenant_members m where m.tenant_id = tenant
    and m.user_id = target_user_id and m.role in ('owner','admin','developer')) into is_creator;
  select coalesce((select p.enabled from public.app_ai_policies p
    where p.app_id = target_app_id and p.tenant_id = tenant), false) into policy_enabled;
  if not is_creator and not (app_status = 'published' and app_visibility = 'public'
      and policy_enabled and exists (select 1 from public.app_installations i
        where i.app_id = target_app_id and i.tenant_id = tenant and i.user_id = target_user_id
          and i.revoked_at is null)) then
    raise exception 'Active app AI entitlement required' using errcode = '42501';
  end if;
  insert into public.ai_privacy_audit_events(request_id, app_id, tenant_id, user_id, purpose_code,
    declared_classification, effective_classification, detected_categories, transformations,
    redaction_counts, policy_version, decision, payer_source, provider)
  values (target_request_id, target_app_id, tenant, target_user_id, 'ai_external_processing',
    target_declared_classification, target_effective_classification,
    coalesce(target_detected_categories,'{}'), coalesce(target_transformations,'{}'),
    target_redaction_counts, target_policy_version, target_decision, target_payer_source, target_provider)
  returning id into audit_id;
  return audit_id;
end;
$$;
revoke all on function public.record_ai_privacy_decision(uuid,uuid,uuid,text,text,text[],text[],jsonb,text,text,text,text) from public, anon, authenticated;
grant execute on function public.record_ai_privacy_decision(uuid,uuid,uuid,text,text,text[],text[],jsonb,text,text,text,text) to service_role;
