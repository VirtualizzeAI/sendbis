-- =============================================================================
-- Send Bis · 0001 · Schema base
-- Plataforma de disparo em massa via WhatsApp Cloud API (WABA oficial).
-- Multi-tenant: tudo pertence a uma organizacao.
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.member_role as enum ('owner', 'admin', 'member');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.member_status as enum ('active', 'disabled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.template_status as enum (
    'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'DISABLED', 'IN_APPEAL', 'DELETED'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.template_category as enum ('MARKETING', 'UTILITY', 'AUTHENTICATION');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.broadcast_status as enum (
    'draft', 'queued', 'running', 'paused', 'completed', 'failed', 'canceled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.recipient_status as enum (
    'pending', 'sending', 'sent', 'delivered', 'read', 'failed'
  );
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Organizacoes e usuarios
-- -----------------------------------------------------------------------------
create table if not exists public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text not null unique,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Espelho de auth.users com os dados de perfil editaveis pelo proprio usuario.
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  email       text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.organization_members (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  user_id          uuid not null references public.profiles(id) on delete cascade,
  role             public.member_role not null default 'member',
  status           public.member_status not null default 'active',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index if not exists organization_members_user_idx
  on public.organization_members (user_id);

create table if not exists public.invitations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  email            text not null,
  role             public.member_role not null default 'member',
  token            text not null unique default encode(gen_random_bytes(24), 'hex'),
  invited_by       uuid references public.profiles(id) on delete set null,
  expires_at       timestamptz not null default (now() + interval '7 days'),
  accepted_at      timestamptz,
  created_at       timestamptz not null default now()
);

-- Um convite aberto por email dentro da organizacao.
create unique index if not exists invitations_pending_unique
  on public.invitations (organization_id, lower(email))
  where accepted_at is null;

-- -----------------------------------------------------------------------------
-- Credenciais da Meta (token cifrado em AES-256-GCM pela aplicacao)
-- -----------------------------------------------------------------------------
create table if not exists public.meta_credentials (
  organization_id          uuid primary key references public.organizations(id) on delete cascade,
  business_id              text not null,
  access_token_ciphertext  text not null,
  app_secret_ciphertext    text,
  token_last4              text,
  graph_version            text not null default 'v22.0',
  status                   text not null default 'unknown',  -- unknown | valid | invalid
  status_message           text,
  last_synced_at           timestamptz,
  updated_by               uuid references public.profiles(id) on delete set null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

-- WhatsApp Business Accounts (WABAs) da Business Manager.
create table if not exists public.whatsapp_accounts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  waba_id          text not null,
  name             text,
  status           text,
  timezone_id      text,
  currency         text,
  message_template_namespace text,
  synced_at        timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  unique (organization_id, waba_id)
);

-- Numeros de telefone conectados a cada WABA. Sao os "canais" de disparo.
create table if not exists public.whatsapp_channels (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations(id) on delete cascade,
  whatsapp_account_id   uuid not null references public.whatsapp_accounts(id) on delete cascade,
  phone_number_id       text not null,
  display_phone_number  text,
  verified_name         text,
  quality_rating        text,
  status                text,
  synced_at             timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  unique (organization_id, phone_number_id)
);

create index if not exists whatsapp_channels_account_idx
  on public.whatsapp_channels (whatsapp_account_id);

-- -----------------------------------------------------------------------------
-- Templates de mensagem
-- -----------------------------------------------------------------------------
create table if not exists public.templates (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations(id) on delete cascade,
  whatsapp_account_id  uuid not null references public.whatsapp_accounts(id) on delete cascade,
  meta_template_id     text,
  name                 text not null,
  language             text not null default 'pt_BR',
  category             public.template_category not null default 'MARKETING',
  status               public.template_status not null default 'PENDING',
  -- Estrutura de componentes exatamente como a Meta devolve/espera.
  components           jsonb not null default '[]'::jsonb,
  -- Metadados derivados: [{ index: 1, sample: "Joao" }, ...]
  variables            jsonb not null default '[]'::jsonb,
  rejected_reason      text,
  created_by           uuid references public.profiles(id) on delete set null,
  synced_at            timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, whatsapp_account_id, name, language)
);

-- Padrao da Meta: minusculas, numeros e underline. Sem acento e sem espaco.
alter table public.templates
  drop constraint if exists templates_name_format;
alter table public.templates
  add constraint templates_name_format
  check (name ~ '^[a-z0-9_]+$' and char_length(name) <= 512);

create index if not exists templates_org_idx
  on public.templates (organization_id, status);

-- -----------------------------------------------------------------------------
-- Disparos (broadcasts) e destinatarios
-- -----------------------------------------------------------------------------
create table if not exists public.broadcasts (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  name              text not null,
  template_id       uuid references public.templates(id) on delete set null,
  channel_id        uuid references public.whatsapp_channels(id) on delete set null,
  created_by        uuid references public.profiles(id) on delete set null,
  status            public.broadcast_status not null default 'draft',
  -- Snapshot do template no momento do disparo (nome/idioma/categoria/components),
  -- para o worker nao depender de alteracoes posteriores.
  template_snapshot jsonb,
  -- { "phone": "Telefone", "variables": { "1": { "type": "column", "value": "Nome" } } }
  column_mapping    jsonb not null default '{}'::jsonb,
  source_file_name  text,
  total_recipients  integer not null default 0,
  sent_count        integer not null default 0,
  delivered_count   integer not null default 0,
  failed_count      integer not null default 0,
  error_message     text,
  started_at        timestamptz,
  completed_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists broadcasts_org_created_idx
  on public.broadcasts (organization_id, created_at desc);

create index if not exists broadcasts_status_idx
  on public.broadcasts (status);

create table if not exists public.broadcast_recipients (
  id               bigserial primary key,
  broadcast_id     uuid not null references public.broadcasts(id) on delete cascade,
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  phone_e164       text not null,
  raw_phone        text,
  -- { "1": "Joao", "2": "10%" }
  variables        jsonb not null default '{}'::jsonb,
  status           public.recipient_status not null default 'pending',
  wamid            text,
  error_code       text,
  error_message    text,
  attempts         smallint not null default 0,
  next_attempt_at  timestamptz not null default now(),
  sent_at          timestamptz,
  updated_at       timestamptz not null default now()
);

create index if not exists broadcast_recipients_broadcast_idx
  on public.broadcast_recipients (broadcast_id, status);

-- Indice que sustenta o claim da fila pelo worker.
create index if not exists broadcast_recipients_queue_idx
  on public.broadcast_recipients (next_attempt_at)
  where status = 'pending';

create index if not exists broadcast_recipients_wamid_idx
  on public.broadcast_recipients (wamid)
  where wamid is not null;

-- Nao repete o mesmo numero dentro de um disparo.
create unique index if not exists broadcast_recipients_unique_phone
  on public.broadcast_recipients (broadcast_id, phone_e164);

-- -----------------------------------------------------------------------------
-- updated_at automatico
-- -----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations', 'profiles', 'organization_members', 'meta_credentials',
    'templates', 'broadcasts', 'broadcast_recipients'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format(
      'create trigger set_updated_at before update on public.%I
       for each row execute function public.touch_updated_at()', t
    );
  end loop;
end $$;
