-- App-scoped user storage and explicit storage consent.
-- Creator apps cannot access these tables directly. All access is through
-- authenticated SECURITY DEFINER RPCs that derive the user from auth.uid().

create table if not exists public.app_user_storage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  app_id uuid not null references public.apps(id) on delete cascade,
  record_key text not null check (length(record_key) between 1 and 128),
  ciphertext text not null check (length(ciphertext) between 1 and 90000),
  nonce text not null check (length(nonce) between 1 and 128),
  algorithm text not null check (algorithm = 'AES-256-GCM'),
  key_version text not null check (length(key_version) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, app_id, record_key)
);

create index if not exists app_user_storage_lookup_idx
  on public.app_user_storage (user_id, app_id, updated_at desc);

alter table public.app_user_storage enable row level security;
revoke all on table public.app_user_storage from anon, authenticated;

create or replace function public.grant_app_storage_consent(
  p_app_id uuid,
  p_actions text[],
  p_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant_id uuid;
  v_grant_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_actions is null or cardinality(p_actions) < 1 or cardinality(p_actions) > 2
     or array_position(p_actions, null) is not null
     or not (p_actions <@ array['read','write']::text[]) then
    raise exception 'Invalid storage consent actions' using errcode = '22023';
  end if;
  if p_expires_at is not null and (p_expires_at <= now() or p_expires_at > now() + interval '365 days') then
    raise exception 'Consent expiry must be within the next 365 days' using errcode = '22023';
  end if;

  select a.tenant_id into v_tenant_id
  from public.apps a
  where a.id = p_app_id and a.visibility = 'public' and a.status = 'published'
  for share;

  if v_tenant_id is null then
    raise exception 'Published public app not found' using errcode = 'P0002';
  end if;

  insert into public.consent_grants
    (user_id, tenant_id, app_id, data_categories, fields, actions, purpose, consent_version, expires_at)
  values
    (v_actor, v_tenant_id, p_app_id, array['app_storage'], '{}'::text[], p_actions, 'app_storage', '1', p_expires_at)
  returning id into v_grant_id;

  insert into public.privacy_audit_events
    (request_id, user_id, tenant_id, app_id, purpose_code, data_categories, transformations, policy_version, decision)
  values
    (gen_random_uuid(), v_actor, v_tenant_id, p_app_id, 'app_storage_consent_grant',
     array['app_storage'], array['user_explicit_grant'], 'app-storage-v1', 'allow');

  return v_grant_id;
end;
$$;

create or replace function public.revoke_app_storage_consent(
  p_app_id uuid,
  p_grant_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.consent_grants g
     set revoked_at = now()
   where g.id = p_grant_id
     and g.app_id = p_app_id
     and g.user_id = v_actor
     and g.purpose = 'app_storage'
     and g.data_categories @> array['app_storage']::text[]
     and g.revoked_at is null
  returning g.tenant_id into v_tenant_id;

  if v_tenant_id is null then
    return false;
  end if;

  insert into public.privacy_audit_events
    (request_id, user_id, tenant_id, app_id, purpose_code, data_categories, transformations, policy_version, decision)
  values
    (gen_random_uuid(), v_actor, v_tenant_id, p_app_id, 'app_storage_consent_revoke',
     array['app_storage'], array['consent_revoked'], 'app-storage-v1', 'block');

  return true;
end;
$$;

create or replace function public.put_app_storage(
  p_app_id uuid,
  p_record_key text,
  p_ciphertext text,
  p_nonce text,
  p_key_version text
)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant_id uuid;
  v_updated_at timestamptz;
  v_record_count bigint;
  v_total_bytes bigint;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_record_key is null or length(p_record_key) < 1 or length(p_record_key) > 128
     or p_ciphertext is null or length(p_ciphertext) < 1 or length(p_ciphertext) > 90000
     or p_nonce is null or length(p_nonce) < 1 or length(p_nonce) > 128
     or p_key_version is null or length(p_key_version) < 1 or length(p_key_version) > 64 then
    raise exception 'Invalid encrypted storage envelope' using errcode = '22023';
  end if;

  select a.tenant_id into v_tenant_id
  from public.apps a
  where a.id = p_app_id and a.visibility = 'public' and a.status = 'published';
  if v_tenant_id is null then
    raise exception 'Published public app not found' using errcode = 'P0002';
  end if;

  perform 1 from public.consent_grants g
  where g.user_id = v_actor and g.app_id = p_app_id and g.tenant_id = v_tenant_id
    and g.purpose = 'app_storage'
    and g.data_categories @> array['app_storage']::text[]
    and g.actions @> array['write']::text[]
    and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
  for update;
  if not found then
    raise exception 'Active app storage write consent required' using errcode = '42501';
  end if;

  -- Serialize quota checks per user/app so concurrent writes cannot bypass limits.
  perform pg_advisory_xact_lock(hashtext(v_actor::text), hashtext(p_app_id::text));

  select count(*), coalesce(sum(octet_length(s.ciphertext)), 0)
    into v_record_count, v_total_bytes
  from public.app_user_storage s
  where s.user_id = v_actor and s.app_id = p_app_id and s.record_key <> p_record_key;

  if v_record_count >= 1000 then
    raise exception 'App storage record limit reached' using errcode = '54000';
  end if;
  if v_total_bytes + octet_length(p_ciphertext) > 10485760 then
    raise exception 'App storage quota exceeded' using errcode = '54000';
  end if;

  insert into public.app_user_storage
    (user_id, tenant_id, app_id, record_key, ciphertext, nonce, algorithm, key_version)
  values
    (v_actor, v_tenant_id, p_app_id, p_record_key, p_ciphertext, p_nonce, 'AES-256-GCM', p_key_version)
  on conflict (user_id, app_id, record_key)
  do update set ciphertext = excluded.ciphertext, nonce = excluded.nonce,
                algorithm = excluded.algorithm, key_version = excluded.key_version,
                tenant_id = excluded.tenant_id, updated_at = now()
  returning updated_at into v_updated_at;

  insert into public.privacy_audit_events
    (request_id, user_id, tenant_id, app_id, purpose_code, data_categories, transformations, policy_version, decision)
  values
    (gen_random_uuid(), v_actor, v_tenant_id, p_app_id, 'app_storage_write',
     array['app_storage'], array['opaque_envelope_received'], 'app-storage-v1', 'allow');

  return v_updated_at;
end;
$$;

create or replace function public.get_app_storage(
  p_app_id uuid,
  p_record_key text default null
)
returns table (
  record_key text,
  ciphertext text,
  nonce text,
  algorithm text,
  key_version text,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_record_key is not null and (length(p_record_key) < 1 or length(p_record_key) > 128) then
    raise exception 'Invalid storage record key' using errcode = '22023';
  end if;

  select a.tenant_id into v_tenant_id
  from public.apps a
  where a.id = p_app_id and a.visibility = 'public' and a.status = 'published';
  if v_tenant_id is null then
    raise exception 'Published public app not found' using errcode = 'P0002';
  end if;

  perform 1 from public.consent_grants g
  where g.user_id = v_actor and g.app_id = p_app_id and g.tenant_id = v_tenant_id
    and g.purpose = 'app_storage'
    and g.data_categories @> array['app_storage']::text[]
    and g.actions @> array['read']::text[]
    and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
  for share;
  if not found then
    raise exception 'Active app storage read consent required' using errcode = '42501';
  end if;

  insert into public.privacy_audit_events
    (request_id, user_id, tenant_id, app_id, purpose_code, data_categories, transformations, policy_version, decision)
  values
    (gen_random_uuid(), v_actor, v_tenant_id, p_app_id, 'app_storage_read',
     array['app_storage'], array['opaque_envelope_returned'], 'app-storage-v1', 'allow');

  return query
    select s.record_key, s.ciphertext, s.nonce, s.algorithm, s.key_version, s.updated_at
    from public.app_user_storage s
    where s.user_id = v_actor and s.app_id = p_app_id
      and s.tenant_id = v_tenant_id
      and (p_record_key is null or s.record_key = p_record_key)
    order by s.updated_at desc
    limit 100;
end;
$$;

create or replace function public.delete_app_storage(
  p_app_id uuid,
  p_record_key text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant_id uuid;
  v_deleted boolean := false;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_record_key is null or length(p_record_key) < 1 or length(p_record_key) > 128 then
    raise exception 'Invalid storage record key' using errcode = '22023';
  end if;

  select a.tenant_id into v_tenant_id
  from public.apps a
  where a.id = p_app_id and a.visibility = 'public' and a.status = 'published';
  if v_tenant_id is null then
    raise exception 'Published public app not found' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.consent_grants g
    where g.user_id = v_actor and g.app_id = p_app_id and g.tenant_id = v_tenant_id
      and g.purpose = 'app_storage'
      and g.data_categories @> array['app_storage']::text[]
      and g.actions @> array['write']::text[]
      and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
  ) then
    raise exception 'Active app storage write consent required' using errcode = '42501';
  end if;

  delete from public.app_user_storage s
  where s.user_id = v_actor and s.app_id = p_app_id
    and s.tenant_id = v_tenant_id and s.record_key = p_record_key;
  v_deleted := found;

  insert into public.privacy_audit_events
    (request_id, user_id, tenant_id, app_id, purpose_code, data_categories, transformations, policy_version, decision)
  values
    (gen_random_uuid(), v_actor, v_tenant_id, p_app_id, 'app_storage_delete',
     array['app_storage'], array['record_delete'], 'app-storage-v1', 'allow');

  return v_deleted;
end;
$$;


create or replace function public.list_app_storage_consents(p_app_id uuid)
returns table (
  grant_id uuid,
  actions text[],
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select a.tenant_id into v_tenant_id
  from public.apps a
  where a.id = p_app_id and a.visibility = 'public' and a.status = 'published';
  if v_tenant_id is null then
    raise exception 'Published public app not found' using errcode = 'P0002';
  end if;

  return query
    select g.id, g.actions, g.expires_at
    from public.consent_grants g
    where g.user_id = v_actor and g.tenant_id = v_tenant_id and g.app_id = p_app_id
      and g.purpose = 'app_storage'
      and g.data_categories @> array['app_storage']::text[]
      and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
    order by g.created_at desc;
end;
$$;
revoke all on function public.list_app_storage_consents(uuid) from public, anon, authenticated;
revoke all on function public.grant_app_storage_consent(uuid, text[], timestamptz) from public, anon, authenticated;
revoke all on function public.revoke_app_storage_consent(uuid, uuid) from public, anon, authenticated;
revoke all on function public.put_app_storage(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_app_storage(uuid, text) from public, anon, authenticated;
revoke all on function public.delete_app_storage(uuid, text) from public, anon, authenticated;

grant execute on function public.list_app_storage_consents(uuid) to authenticated;
grant execute on function public.grant_app_storage_consent(uuid, text[], timestamptz) to authenticated;
grant execute on function public.revoke_app_storage_consent(uuid, uuid) to authenticated;
grant execute on function public.put_app_storage(uuid, text, text, text, text) to authenticated;
grant execute on function public.get_app_storage(uuid, text) to authenticated;
grant execute on function public.delete_app_storage(uuid, text) to authenticated;
