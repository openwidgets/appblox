-- Minimal per-user/per-app AI request reservations and usage metering.
create table if not exists public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  app_id uuid not null references public.apps(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  payer_source text not null check (payer_source in ('appblox','user_byok','creator_byok')),
  provider text not null check (provider in ('openai','anthropic')),
  model text not null,
  status text not null check (status in ('reserved','completed','failed')),
  reserved_output_tokens integer not null check (reserved_output_tokens between 1 and 2048),
  input_chars integer not null check (input_chars between 1 and 24000),
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists ai_usage_events_daily_user_app_idx
  on public.ai_usage_events (user_id, app_id, created_at desc);

alter table public.ai_usage_events enable row level security;
revoke all on public.ai_usage_events from anon, authenticated;

create or replace function public.reserve_ai_usage(
  target_app_id uuid,
  target_request_id uuid,
  target_payer_source text,
  target_provider text,
  target_model text,
  target_output_tokens integer,
  target_input_chars integer
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  tenant uuid;
  reservation_id uuid;
  daily_calls integer;
  daily_output integer;
  daily_chars integer;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_payer_source not in ('appblox','user_byok','creator_byok')
     or target_provider not in ('openai','anthropic')
     or target_output_tokens not between 1 and 2048
     or target_input_chars not between 1 and 24000
     or target_model is null or length(target_model) > 128 then
    raise exception 'Invalid AI usage reservation' using errcode = '22023';
  end if;

  select a.tenant_id into tenant
  from public.apps a
  where a.id = target_app_id
    and a.status in ('draft','published')
  for share;

  if tenant is null or not exists (
    select 1 from public.tenant_members m
    where m.tenant_id = tenant
      and m.user_id = actor
      and m.role in ('owner','admin','developer')
  ) then
    raise exception 'Creator access required for this app' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':' || target_app_id::text || ':' || current_date::text, 0));

  select count(*)::integer,
         coalesce(sum(reserved_output_tokens),0)::integer,
         coalesce(sum(input_chars),0)::integer
    into daily_calls, daily_output, daily_chars
  from public.ai_usage_events
  where user_id = actor
    and app_id = target_app_id
    and created_at >= date_trunc('day', now());

  if daily_calls >= 30 or daily_output + target_output_tokens > 30000
     or daily_chars + target_input_chars > 300000 then
    raise exception 'Daily AI allowance reached for this app' using errcode = '54000';
  end if;

  insert into public.ai_usage_events(
    request_id, app_id, tenant_id, user_id, payer_source, provider, model,
    status, reserved_output_tokens, input_chars
  ) values (
    target_request_id, target_app_id, tenant, actor, target_payer_source, target_provider, target_model,
    'reserved', target_output_tokens, target_input_chars
  ) returning id into reservation_id;

  return reservation_id;
end;
$$;

create or replace function public.finalize_ai_usage(
  target_reservation_id uuid,
  request_succeeded boolean,
  actual_input_tokens integer default null,
  actual_output_tokens integer default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if actual_input_tokens is not null and actual_input_tokens < 0
     or actual_output_tokens is not null and actual_output_tokens < 0 then
    raise exception 'Invalid token usage' using errcode = '22023';
  end if;

  update public.ai_usage_events
     set status = case when request_succeeded then 'completed' else 'failed' end,
         input_tokens = actual_input_tokens,
         output_tokens = actual_output_tokens,
         completed_at = now()
   where id = target_reservation_id
     and user_id = actor
     and status = 'reserved';

  return found;
end;
$$;

revoke all on function public.reserve_ai_usage(uuid,uuid,text,text,text,integer,integer) from public;
revoke all on function public.finalize_ai_usage(uuid,boolean,integer,integer) from public;
grant execute on function public.reserve_ai_usage(uuid,uuid,text,text,text,integer,integer) to authenticated;
grant execute on function public.finalize_ai_usage(uuid,boolean,integer,integer) to authenticated;
