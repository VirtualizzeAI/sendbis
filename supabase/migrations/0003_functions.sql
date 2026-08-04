-- =============================================================================
-- Send Bis · 0003 · Funcoes, triggers e views
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Slug unico a partir do nome da organizacao ("Acme Ltda" -> "acme-ltda")
-- -----------------------------------------------------------------------------
create or replace function public.generate_org_slug(p_name text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  base_slug text;
  candidate text;
  suffix    integer := 1;
begin
  base_slug := lower(translate(
    coalesce(nullif(trim(p_name), ''), 'org'),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
    'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'
  ));
  base_slug := regexp_replace(base_slug, '[^a-z0-9]+', '-', 'g');
  base_slug := trim(both '-' from base_slug);
  if base_slug = '' then
    base_slug := 'org';
  end if;

  candidate := base_slug;
  while exists (select 1 from public.organizations o where o.slug = candidate) loop
    suffix := suffix + 1;
    candidate := base_slug || '-' || suffix;
  end loop;

  return candidate;
end;
$$;

-- -----------------------------------------------------------------------------
-- Novo usuario no auth.users -> perfil (+ organizacao ou aceite de convite)
--
-- raw_user_meta_data aceita:
--   full_name          nome do usuario
--   organization_name  cria a organizacao e o usuario vira owner
--   invitation_token   entra na organizacao do convite com o papel definido
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org_name   text := nullif(trim(new.raw_user_meta_data ->> 'organization_name'), '');
  v_token      text := nullif(trim(new.raw_user_meta_data ->> 'invitation_token'), '');
  v_full_name  text := nullif(trim(new.raw_user_meta_data ->> 'full_name'), '');
  v_org_id     uuid;
  v_invitation public.invitations%rowtype;
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(v_full_name, split_part(new.email, '@', 1)), new.email)
  on conflict (id) do update
    set full_name = coalesce(excluded.full_name, public.profiles.full_name),
        email     = excluded.email;

  if v_token is not null then
    select * into v_invitation
    from public.invitations i
    where i.token = v_token
      and i.accepted_at is null
      and i.expires_at > now()
      and lower(i.email) = lower(new.email);

    if found then
      insert into public.organization_members (organization_id, user_id, role, status)
      values (v_invitation.organization_id, new.id, v_invitation.role, 'active')
      on conflict (organization_id, user_id) do update
        set status = 'active';

      update public.invitations set accepted_at = now() where id = v_invitation.id;
      return new;
    end if;
  end if;

  if v_org_name is not null then
    insert into public.organizations (name, slug)
    values (v_org_name, public.generate_org_slug(v_org_name))
    returning id into v_org_id;

    insert into public.organization_members (organization_id, user_id, role, status)
    values (v_org_id, new.id, 'owner', 'active');
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Aceite de convite por um usuario que ja existe
-- -----------------------------------------------------------------------------
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_email text;
  v_invitation public.invitations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select email into v_user_email from auth.users where id = auth.uid();

  select * into v_invitation
  from public.invitations i
  where i.token = p_token
    and i.accepted_at is null
    and i.expires_at > now();

  if not found then
    raise exception 'invitation_invalid';
  end if;

  if lower(v_invitation.email) <> lower(v_user_email) then
    raise exception 'invitation_email_mismatch';
  end if;

  insert into public.organization_members (organization_id, user_id, role, status)
  values (v_invitation.organization_id, auth.uid(), v_invitation.role, 'active')
  on conflict (organization_id, user_id) do update
    set status = 'active';

  update public.invitations set accepted_at = now() where id = v_invitation.id;

  return v_invitation.organization_id;
end;
$$;

grant execute on function public.accept_invitation(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Protecao: a organizacao nunca pode ficar sem owner ativo
-- -----------------------------------------------------------------------------
create or replace function public.guard_last_owner()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owners integer;
begin
  -- Continua sendo owner ativo: nada a proteger.
  if tg_op = 'UPDATE' and new.role = 'owner' and new.status = 'active' then
    return new;
  end if;

  if old.role = 'owner' and old.status = 'active' then
    select count(*) into v_owners
    from public.organization_members m
    where m.organization_id = old.organization_id
      and m.role = 'owner'
      and m.status = 'active'
      and m.id <> old.id;

    if v_owners = 0 then
      raise exception 'last_owner_protected';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_last_owner on public.organization_members;
create trigger protect_last_owner
  before update or delete on public.organization_members
  for each row execute function public.guard_last_owner();

-- -----------------------------------------------------------------------------
-- Fila de envio: o worker reivindica um lote de destinatarios.
-- FOR UPDATE ... SKIP LOCKED garante que dois workers nunca peguem a mesma linha.
-- Uso exclusivo da service role (execute revogado de anon/authenticated).
-- -----------------------------------------------------------------------------
create or replace function public.claim_broadcast_batch(p_limit integer default 50)
returns table (
  recipient_id            bigint,
  broadcast_id            uuid,
  organization_id         uuid,
  phone_e164              text,
  variables               jsonb,
  attempts                smallint,
  template_snapshot       jsonb,
  phone_number_id         text,
  access_token_ciphertext text,
  graph_version           text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
  with claimed as (
    update public.broadcast_recipients r
    set status = 'sending', updated_at = now()
    where r.id in (
      select r2.id
      from public.broadcast_recipients r2
      join public.broadcasts b on b.id = r2.broadcast_id
      where r2.status = 'pending'
        and r2.next_attempt_at <= now()
        and b.status = 'running'
      order by r2.next_attempt_at
      limit p_limit
      for update of r2 skip locked
    )
    returning r.id, r.broadcast_id, r.organization_id, r.phone_e164, r.variables, r.attempts
  )
  select
    c.id,
    c.broadcast_id,
    c.organization_id,
    c.phone_e164,
    c.variables,
    c.attempts,
    b.template_snapshot,
    ch.phone_number_id,
    mc.access_token_ciphertext,
    mc.graph_version
  from claimed c
  join public.broadcasts b        on b.id = c.broadcast_id
  join public.whatsapp_channels ch on ch.id = b.channel_id
  join public.meta_credentials mc  on mc.organization_id = c.organization_id;
end;
$$;

revoke all on function public.claim_broadcast_batch(integer) from public;
revoke all on function public.claim_broadcast_batch(integer) from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Recalcula os contadores do disparo e fecha quando nao sobra pendente.
-- -----------------------------------------------------------------------------
create or replace function public.refresh_broadcast_counters(p_broadcast_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total      integer;
  v_sent       integer;
  v_delivered  integer;
  v_failed     integer;
  v_open       integer;
begin
  select
    count(*),
    count(*) filter (where status in ('sent', 'delivered', 'read')),
    count(*) filter (where status in ('delivered', 'read')),
    count(*) filter (where status = 'failed'),
    count(*) filter (where status in ('pending', 'sending'))
  into v_total, v_sent, v_delivered, v_failed, v_open
  from public.broadcast_recipients
  where broadcast_id = p_broadcast_id;

  update public.broadcasts b
  set sent_count       = v_sent,
      delivered_count  = v_delivered,
      failed_count     = v_failed,
      total_recipients = greatest(b.total_recipients, v_total),
      status = case
        when b.status = 'running' and v_open = 0 then 'completed'::public.broadcast_status
        else b.status
      end,
      completed_at = case
        when b.status = 'running' and v_open = 0 then now()
        else b.completed_at
      end
  where b.id = p_broadcast_id;
end;
$$;

revoke all on function public.refresh_broadcast_counters(uuid) from public;
revoke all on function public.refresh_broadcast_counters(uuid) from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Totais do dashboard. security_invoker faz a view respeitar as policies.
-- -----------------------------------------------------------------------------
create or replace view public.dashboard_stats
with (security_invoker = on) as
select
  b.organization_id,
  count(*)::bigint                            as total_broadcasts,
  coalesce(sum(b.sent_count), 0)::bigint      as total_sent,
  coalesce(sum(b.delivered_count), 0)::bigint as total_delivered,
  coalesce(sum(b.failed_count), 0)::bigint    as total_failed,
  coalesce(sum(b.total_recipients), 0)::bigint as total_recipients
from public.broadcasts b
group by b.organization_id;

grant select on public.dashboard_stats to authenticated;

-- -----------------------------------------------------------------------------
-- Realtime: acompanhar o progresso do disparo na tela de detalhe.
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'broadcasts'
     )
  then
    alter publication supabase_realtime add table public.broadcasts;
  end if;
end $$;
