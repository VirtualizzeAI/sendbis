-- =============================================================================
-- Send Bis · 0002 · Row Level Security
-- Isolamento por organizacao. Nenhuma linha atravessa a fronteira da org.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers. SECURITY DEFINER para nao recair em recursao infinita quando a
-- policy de organization_members precisa consultar organization_members.
-- -----------------------------------------------------------------------------
create or replace function public.current_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.organization_id
  from public.organization_members m
  where m.user_id = auth.uid()
    and m.status = 'active';
$$;

create or replace function public.has_org_role(
  p_organization_id uuid,
  p_roles public.member_role[]
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = any (p_roles)
  );
$$;

create or replace function public.shares_org_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.organization_members mine
    join public.organization_members theirs
      on theirs.organization_id = mine.organization_id
    where mine.user_id = auth.uid()
      and mine.status = 'active'
      and theirs.user_id = p_user_id
  );
$$;

grant execute on function public.current_org_ids() to authenticated;
grant execute on function public.has_org_role(uuid, public.member_role[]) to authenticated;
grant execute on function public.shares_org_with(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Habilita RLS em tudo
-- -----------------------------------------------------------------------------
alter table public.organizations        enable row level security;
alter table public.profiles             enable row level security;
alter table public.organization_members enable row level security;
alter table public.invitations          enable row level security;
alter table public.meta_credentials     enable row level security;
alter table public.whatsapp_accounts    enable row level security;
alter table public.whatsapp_channels    enable row level security;
alter table public.templates            enable row level security;
alter table public.broadcasts           enable row level security;
alter table public.broadcast_recipients enable row level security;

-- -----------------------------------------------------------------------------
-- organizations
-- Criacao acontece no signup (trigger SECURITY DEFINER), nao pelo cliente.
-- -----------------------------------------------------------------------------
drop policy if exists organizations_select on public.organizations;
create policy organizations_select on public.organizations
  for select to authenticated
  using (id in (select public.current_org_ids()));

drop policy if exists organizations_update on public.organizations;
create policy organizations_update on public.organizations
  for update to authenticated
  using (public.has_org_role(id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(id, array['owner', 'admin']::public.member_role[]));

-- -----------------------------------------------------------------------------
-- profiles
-- -----------------------------------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_org_with(id));

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- organization_members
-- -----------------------------------------------------------------------------
drop policy if exists members_select on public.organization_members;
create policy members_select on public.organization_members
  for select to authenticated
  using (organization_id in (select public.current_org_ids()));

drop policy if exists members_manage on public.organization_members;
create policy members_manage on public.organization_members
  for all to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- -----------------------------------------------------------------------------
-- invitations · so owner/admin enxerga e gerencia.
-- Aceitar convite passa por public.accept_invitation() (SECURITY DEFINER).
-- -----------------------------------------------------------------------------
drop policy if exists invitations_manage on public.invitations;
create policy invitations_manage on public.invitations
  for all to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- -----------------------------------------------------------------------------
-- meta_credentials · dado sensivel, restrito a owner/admin.
-- -----------------------------------------------------------------------------
drop policy if exists meta_credentials_manage on public.meta_credentials;
create policy meta_credentials_manage on public.meta_credentials
  for all to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- -----------------------------------------------------------------------------
-- whatsapp_accounts / whatsapp_channels
-- Leitura para qualquer membro; escrita (sync) so owner/admin.
-- -----------------------------------------------------------------------------
drop policy if exists whatsapp_accounts_select on public.whatsapp_accounts;
create policy whatsapp_accounts_select on public.whatsapp_accounts
  for select to authenticated
  using (organization_id in (select public.current_org_ids()));

drop policy if exists whatsapp_accounts_manage on public.whatsapp_accounts;
create policy whatsapp_accounts_manage on public.whatsapp_accounts
  for all to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));

drop policy if exists whatsapp_channels_select on public.whatsapp_channels;
create policy whatsapp_channels_select on public.whatsapp_channels
  for select to authenticated
  using (organization_id in (select public.current_org_ids()));

drop policy if exists whatsapp_channels_manage on public.whatsapp_channels;
create policy whatsapp_channels_manage on public.whatsapp_channels
  for all to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- -----------------------------------------------------------------------------
-- templates · qualquer membro ativo cria e edita.
-- -----------------------------------------------------------------------------
drop policy if exists templates_select on public.templates;
create policy templates_select on public.templates
  for select to authenticated
  using (organization_id in (select public.current_org_ids()));

drop policy if exists templates_write on public.templates;
create policy templates_write on public.templates
  for all to authenticated
  using (organization_id in (select public.current_org_ids()))
  with check (organization_id in (select public.current_org_ids()));

-- -----------------------------------------------------------------------------
-- broadcasts · qualquer membro ativo dispara; excluir so owner/admin.
-- -----------------------------------------------------------------------------
drop policy if exists broadcasts_select on public.broadcasts;
create policy broadcasts_select on public.broadcasts
  for select to authenticated
  using (organization_id in (select public.current_org_ids()));

drop policy if exists broadcasts_insert on public.broadcasts;
create policy broadcasts_insert on public.broadcasts
  for insert to authenticated
  with check (organization_id in (select public.current_org_ids()));

drop policy if exists broadcasts_update on public.broadcasts;
create policy broadcasts_update on public.broadcasts
  for update to authenticated
  using (organization_id in (select public.current_org_ids()))
  with check (organization_id in (select public.current_org_ids()));

drop policy if exists broadcasts_delete on public.broadcasts;
create policy broadcasts_delete on public.broadcasts
  for delete to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));

-- -----------------------------------------------------------------------------
-- broadcast_recipients · o worker usa a service role e ignora RLS.
-- -----------------------------------------------------------------------------
drop policy if exists broadcast_recipients_select on public.broadcast_recipients;
create policy broadcast_recipients_select on public.broadcast_recipients
  for select to authenticated
  using (organization_id in (select public.current_org_ids()));

drop policy if exists broadcast_recipients_insert on public.broadcast_recipients;
create policy broadcast_recipients_insert on public.broadcast_recipients
  for insert to authenticated
  with check (organization_id in (select public.current_org_ids()));

drop policy if exists broadcast_recipients_delete on public.broadcast_recipients;
create policy broadcast_recipients_delete on public.broadcast_recipients
  for delete to authenticated
  using (organization_id in (select public.current_org_ids()));
