-- =============================================================================
-- Send Bis · 0004 · Seed opcional para desenvolvimento
--
-- Roda apenas se existir um usuario em auth.users que ainda nao pertence a
-- nenhuma organizacao. Em producao isso nunca dispara, porque o cadastro ja
-- cria a organizacao junto com o usuario.
--
-- Nao cria credenciais da Meta: elas precisam ser cadastradas na aba
-- Configuracoes > Meta, para o token ser cifrado pela aplicacao.
-- =============================================================================

do $$
declare
  v_user_id uuid;
  v_org_id  uuid;
  v_waba_id uuid;
  v_chan_id uuid;
  v_tpl_id  uuid;
  v_bc_id   uuid;
begin
  select u.id into v_user_id
  from auth.users u
  where not exists (
    select 1 from public.organization_members m where m.user_id = u.id
  )
  order by u.created_at
  limit 1;

  if v_user_id is null then
    raise notice 'Seed ignorado: nenhum usuario sem organizacao.';
    return;
  end if;

  insert into public.profiles (id, email, full_name)
  select v_user_id, u.email, coalesce(u.raw_user_meta_data ->> 'full_name', 'Usuario Demo')
  from auth.users u where u.id = v_user_id
  on conflict (id) do nothing;

  insert into public.organizations (name, slug)
  values ('Organizacao Demo', public.generate_org_slug('Organizacao Demo'))
  returning id into v_org_id;

  insert into public.organization_members (organization_id, user_id, role, status)
  values (v_org_id, v_user_id, 'owner', 'active');

  insert into public.whatsapp_accounts (organization_id, waba_id, name, status, currency)
  values (v_org_id, '000000000000000', 'WABA Demo', 'CONNECTED', 'BRL')
  returning id into v_waba_id;

  insert into public.whatsapp_channels (
    organization_id, whatsapp_account_id, phone_number_id,
    display_phone_number, verified_name, quality_rating, status
  )
  values (
    v_org_id, v_waba_id, '111111111111111',
    '+55 11 90000-0000', 'Send Bis Demo', 'GREEN', 'CONNECTED'
  )
  returning id into v_chan_id;

  insert into public.templates (
    organization_id, whatsapp_account_id, name, language, category, status,
    components, variables, created_by
  )
  values (
    v_org_id, v_waba_id, 'boas_vindas_demo', 'pt_BR', 'MARKETING', 'APPROVED',
    jsonb_build_array(
      jsonb_build_object(
        'type', 'BODY',
        'text', 'Ola {{1}}, tudo bem? Preparamos uma condicao especial de {{2}} para voce.',
        'example', jsonb_build_object('body_text', jsonb_build_array(jsonb_build_array('Joao', '20%')))
      ),
      jsonb_build_object('type', 'FOOTER', 'text', 'Send Bis'),
      jsonb_build_object(
        'type', 'BUTTONS',
        'buttons', jsonb_build_array(jsonb_build_object('type', 'QUICK_REPLY', 'text', 'Quero saber mais'))
      )
    ),
    jsonb_build_array(
      jsonb_build_object('index', 1, 'sample', 'Joao'),
      jsonb_build_object('index', 2, 'sample', '20%')
    ),
    v_user_id
  )
  returning id into v_tpl_id;

  insert into public.broadcasts (
    organization_id, name, template_id, channel_id, created_by, status,
    source_file_name, total_recipients, sent_count, delivered_count, failed_count,
    started_at, completed_at
  )
  values (
    v_org_id, 'Campanha de exemplo', v_tpl_id, v_chan_id, v_user_id, 'completed',
    'contatos-demo.xlsx', 3, 3, 2, 0, now() - interval '2 hours', now() - interval '1 hour'
  )
  returning id into v_bc_id;

  insert into public.broadcast_recipients (
    broadcast_id, organization_id, phone_e164, raw_phone, variables, status, sent_at
  )
  values
    (v_bc_id, v_org_id, '+5511900000001', '11900000001', '{"1":"Joao","2":"20%"}',  'delivered', now() - interval '2 hours'),
    (v_bc_id, v_org_id, '+5511900000002', '11900000002', '{"1":"Maria","2":"20%"}', 'delivered', now() - interval '2 hours'),
    (v_bc_id, v_org_id, '+5511900000003', '11900000003', '{"1":"Ana","2":"20%"}',   'sent',      now() - interval '2 hours');

  raise notice 'Seed aplicado na organizacao %', v_org_id;
end $$;
