# Send Bis

Plataforma de disparo em massa pelo WhatsApp usando a **API oficial (WhatsApp Cloud API / WABA)**.
Multi-tenant: tudo pertence a uma organização, e cada organização tem seus próprios usuários,
credenciais da Meta, templates e disparos.

| Página | O que faz |
| --- | --- |
| **Dashboard** | Total de disparos, total de envios e os últimos disparos com nome, template, autor, data/hora e enviados/base |
| **Disparos** | Lista com nome, categoria, status e envios/base + criação de disparo em 3 passos (dados → planilha → mapeamento) |
| **Templates** | Lista com nome, categoria e status, preview em modal, criação/edição no padrão da Meta |
| **Configurações** | Abas Conexões, Equipe, Meta e Perfil |

## Stack

- **Next.js 15** (App Router, Server Actions) + TypeScript + Tailwind CSS v4
- **Supabase** (Postgres + Auth + Row Level Security + Realtime)
- **Worker Node** com fila no próprio Postgres (`FOR UPDATE SKIP LOCKED`) — sem Redis
- **Docker Compose** (web + worker + Caddy com TLS automático) para a VPS

---

## 1. Configurar o Supabase

1. Crie um projeto em [supabase.com](https://supabase.com).
2. Aplique as migrations, na ordem, em **SQL Editor**:

   | Arquivo | Conteúdo |
   | --- | --- |
   | `supabase/migrations/0001_schema.sql` | Tabelas, enums, índices e triggers de `updated_at` |
   | `supabase/migrations/0002_rls.sql` | RLS e policies por organização |
   | `supabase/migrations/0003_functions.sql` | Trigger de cadastro, convites, fila de envio, contadores e view do dashboard |
   | `supabase/migrations/0004_seed.sql` | *(opcional)* dados de exemplo para desenvolvimento |

   Com o Supabase CLI:

   ```bash
   supabase link --project-ref SEU_PROJECT_REF
   supabase db push
   ```

3. Em **Authentication > Providers**, mantenha o provider de email ativo. Para testar mais rápido em
   desenvolvimento, desligue *Confirm email*.
4. Em **Project Settings > API**, copie `URL`, `anon key` e `service_role key`.

## 2. Rodar localmente

```bash
cp .env.example .env
npm run keygen           # gere a ENCRYPTION_KEY e cole no .env
npm install
npm run dev              # aplicação em http://localhost:3000
npm run worker           # em outro terminal: worker de disparo
```

Crie sua conta em `/cadastro` — o cadastro já cria a organização e te define como proprietário.

## 3. Conectar a Meta

1. Na Business Manager, crie um **System User** com acesso às WABAs e gere um token permanente com
   as permissões `whatsapp_business_management` e `whatsapp_business_messaging`.
2. Em **Configurações > Meta**, informe o ID da Business Manager, o token e (recomendado) o App
   Secret. O token é validado contra a Graph API na hora e gravado cifrado com AES-256-GCM — a
   interface só volta a exibir os 4 últimos caracteres.
3. Em **Configurações > Conexões**, clique em *Sincronizar com a Meta* para importar as WABAs e os
   números conectados.
4. Em **Templates**, clique em *Sincronizar* para importar os templates existentes, ou crie um novo.

### Webhook de status (entregue/lido)

No app da Meta, em **WhatsApp > Configuração**, cadastre:

- **URL de callback:** `https://SEU_DOMINIO/api/webhooks/meta`
- **Token de verificação:** o valor de `META_WEBHOOK_VERIFY_TOKEN` no `.env`
- **Campo assinado:** `messages`

A assinatura `X-Hub-Signature-256` é conferida com o App Secret da organização. Em produção, um
evento sem App Secret cadastrado é rejeitado.

## 4. Criar um disparo

1. **Disparos > Novo disparo**: nome, template (só os aprovados aparecem) e canal.
2. Envie a planilha (`.xlsx`, `.xlsm`, `.csv`, `.tsv`). A primeira linha precisa ser o cabeçalho.
   Para `.xls` ou `.ods`, salve antes como `.xlsx` ou `.csv`.
3. Selecione a coluna dos telefones e mapeie cada variável `{{n}}` do template para uma coluna ou um
   valor fixo. O preview mostra como a mensagem sai com os dados da primeira linha.

Os telefones são normalizados para E.164 (`(11) 99999-9999` → `+5511999999999`, incluindo a correção
do nono dígito em celulares brasileiros antigos). Inválidos e repetidos são descartados na criação.

### Quem não recebeu

No detalhe do disparo, a aba **Não enviados** lista os contatos cuja mensagem a Meta recusou, com o
código e o motivo de cada falha. O botão **Baixar CSV** exporta a lista com uma coluna por variável
do template — o arquivo pode ser reenviado direto no wizard de um novo disparo, sem cruzar planilhas
à mão.

Sem o webhook configurado, os status param em *Enviado* (a Meta aceitou a mensagem) ou *Falhou*.
*Entregue* e *Lido* só aparecem se você cadastrar o webhook — veja a seção anterior.

## 5. Deploy na VPS

Pré-requisitos: Docker e Docker Compose na VPS, e um domínio apontando para o IP dela.

```bash
git clone <url-do-repositorio> sendbis && cd sendbis
cp .env.example .env && nano .env      # preencha tudo, incluindo APP_URL e APP_DOMAIN
docker compose up -d --build
docker compose logs -f worker
```

- O **Caddy** emite e renova o certificado TLS sozinho, desde que `APP_DOMAIN` seja um domínio
  público apontando para a VPS.
- Ajuste `MESSAGES_PER_SECOND` ao limite de throughput da sua WABA. Comece baixo e suba aos poucos.
- Para atualizar: `git pull && docker compose up -d --build`.

Como toda a fila vive no Postgres, reiniciar os containers (ou a VPS) retoma os disparos exatamente
de onde pararam. O worker também devolve para a fila o lote em andamento ao receber `SIGTERM`.

### VPS que já tem um proxy (Coolify, Dokploy, Traefik)

Se as portas 80/443 já estão ocupadas — o sintoma é `Bind for 0.0.0.0:80 failed: port is already
allocated` ao subir o stack — **não** suba um segundo proxy. Use o override, que pendura a aplicação
no Traefik existente e deixa o TLS por conta dele:

```bash
# confira o nome da rede do proxy (Coolify usa "coolify")
docker inspect coolify-proxy --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}'

# ajuste PROXY_NETWORK no .env se for diferente, e suba sem o caddy
docker compose -f docker-compose.yml -f docker-compose.proxy.yml up -d web worker
```

O override adiciona as labels do Traefik usando o `APP_DOMAIN` do `.env` e conecta o container
`web` à rede do proxy. O serviço `caddy` continua definido no compose base, mas só sobe quando você
o pede explicitamente.

---

## Papéis

| Papel | Pode |
| --- | --- |
| **Proprietário** | Tudo, incluindo trocar papéis de outros membros |
| **Administrador** | Credenciais da Meta, conexões, equipe, templates e disparos |
| **Membro** | Templates e disparos (não vê as credenciais da Meta) |

A organização nunca fica sem proprietário ativo — o banco bloqueia a remoção do último.

## Comandos

```bash
npm run dev          # desenvolvimento
npm run build        # build de produção
npm run start        # servir o build
npm run worker       # worker de disparo
npm run smoke        # verificações das libs (cifra, planilha, telefone, template, Meta)
npm run lint         # ESLint
npm run typecheck    # tsc --noEmit
npm run keygen       # gera uma ENCRYPTION_KEY
```

## Estrutura

```
src/
  app/
    (auth)/           login, cadastro, convite
    (app)/            dashboard, disparos, templates, configuracoes
    api/webhooks/meta rota do webhook de status
  components/         UI, shell, preview de template, modal
  lib/
    supabase/         clients (browser, server, service role, middleware)
    meta/             cliente da Graph API e regras de template
    crypto.ts         AES-256-GCM e verificação da assinatura do webhook
    spreadsheet.ts    leitura de planilhas e normalização E.164
  server/actions/     server actions por domínio
worker/index.ts       consumidor da fila de envio
supabase/migrations/  schema, RLS, funções e seed
```

## Limitações desta versão

- Templates são **somente texto**: cabeçalho de mídia (imagem, vídeo, documento) fica para uma
  próxima etapa, como combinado.
- Variáveis são suportadas no corpo da mensagem. Cabeçalho e botões usam conteúdo fixo.
- `.xls` e `.ods` não são lidos diretamente; converta para `.xlsx` ou `.csv`.
- Convites são gerados como link para você compartilhar — não há envio de email pela plataforma.
