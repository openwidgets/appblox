-- AppBlox initial multi-tenant foundation.
-- Apply only to a new Supabase project after reviewing the schema and RLS policies.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.creator_tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending','active','suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.tenant_members (
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','developer','analyst')),
  created_at timestamptz not null default now(),
  primary key (tenant_id,user_id)
);

create table if not exists public.apps (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  slug text not null,
  name text not null,
  description text not null default '',
  visibility text not null default 'private' check (visibility in ('private','public')),
  status text not null default 'draft' check (status in ('draft','review','published','suspended','archived')),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id,slug)
);

create table if not exists public.consent_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null references public.creator_tenants(id) on delete cascade,
  app_id uuid not null references public.apps(id) on delete cascade,
  data_categories text[] not null,
  fields text[] not null default '{}',
  actions text[] not null check (actions <@ array['read','write']::text[]),
  purpose text not null,
  consent_version text not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (cardinality(data_categories) > 0),
  check (purpose <> '')
);

create table if not exists public.vault_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  record_key text not null,
  ciphertext text not null,
  key_version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id,category,record_key)
);

create table if not exists public.ai_credential_metadata (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users(id) on delete cascade,
  owner_tenant_id uuid references public.creator_tenants(id) on delete cascade,
  provider text not null,
  secret_reference text not null,
  allowed_models text[] not null default '{}',
  status text not null default 'active' check (status in ('active','revoked','expired')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(owner_user_id,owner_tenant_id) = 1)
);

create table if not exists public.privacy_audit_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  user_id uuid references auth.users(id) on delete set null,
  tenant_id uuid references public.creator_tenants(id) on delete set null,
  app_id uuid references public.apps(id) on delete set null,
  purpose_code text not null,
  data_categories text[] not null default '{}',
  transformations text[] not null default '{}',
  provider text,
  model text,
  credential_owner_type text check (credential_owner_type in ('user','creator','platform')),
  policy_version text not null,
  decision text not null check (decision in ('allow','transform','block','require_consent','private_processing')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.creator_tenants enable row level security;
alter table public.tenant_members enable row level security;
alter table public.apps enable row level security;
alter table public.consent_grants enable row level security;
alter table public.vault_records enable row level security;
alter table public.ai_credential_metadata enable row level security;
alter table public.privacy_audit_events enable row level security;

create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "tenant_members_select_self" on public.tenant_members for select using (auth.uid() = user_id);
create policy "tenant_select_member" on public.creator_tenants for select using (
  exists (select 1 from public.tenant_members m where m.tenant_id = id and m.user_id = auth.uid())
);

create policy "apps_public_or_member_read" on public.apps for select using (
  (visibility = 'public' and status = 'published')
  or exists (select 1 from public.tenant_members m where m.tenant_id = apps.tenant_id and m.user_id = auth.uid())
);

-- App writes, consent administration, vault access, credential metadata and audit writes
-- are intentionally service-mediated. No client-side write policy is granted here.
-- Server routes must enforce tenant membership, consent, purpose, and app scope before using
-- a narrowly scoped server credential. Do not expose the service-role key to clients.
