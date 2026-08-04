import { Card } from "@/components/ui";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

import { MetaCredentialsForm } from "./meta-form";

export async function MetaTab({ session }: { session: Session }) {
  const canManage = session.role === "owner" || session.role === "admin";

  if (!canManage) {
    return (
      <Card>
        <p className="px-4 py-6 text-sm text-muted">
          Apenas administradores podem ver e alterar as credenciais da Meta.
        </p>
      </Card>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("meta_credentials")
    .select("business_id, token_last4, graph_version, status, last_synced_at, app_secret_ciphertext")
    .eq("organization_id", session.organization.id)
    .maybeSingle();

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-base font-semibold text-ink">Credenciais da Meta</h2>
        <p className="mt-1 text-sm text-muted">
          O token e gravado cifrado (AES-256-GCM) e nunca volta para a tela. Use um token de System
          User com as permissoes <code className="text-xs">whatsapp_business_management</code> e{" "}
          <code className="text-xs">whatsapp_business_messaging</code>.
        </p>

        <MetaCredentialsForm
          initial={{
            businessId: data?.business_id ?? "",
            graphVersion: data?.graph_version ?? "v22.0",
            tokenLast4: data?.token_last4 ?? null,
            hasAppSecret: Boolean(data?.app_secret_ciphertext),
            hasToken: Boolean(data),
          }}
        />
      </Card>

      {data ? (
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-ink">Situacao</h3>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted">Business Manager</dt>
              <dd className="font-medium text-ink">{data.business_id}</dd>
            </div>
            <div>
              <dt className="text-muted">Versao da Graph API</dt>
              <dd className="font-medium text-ink">{data.graph_version}</dd>
            </div>
            <div>
              <dt className="text-muted">Token</dt>
              <dd className="font-medium text-ink">
                {data.token_last4 ? `•••• ${data.token_last4}` : "Salvo"}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Ultima sincronizacao</dt>
              <dd className="font-medium text-ink">{formatDateTime(data.last_synced_at)}</dd>
            </div>
          </dl>
        </Card>
      ) : null}

      <Card className="p-5">
        <h3 className="text-sm font-semibold text-ink">Webhook de status</h3>
        <p className="mt-1 text-sm text-muted">
          Cadastre esta URL no app da Meta (produto WhatsApp &gt; Configuracao) para receber os
          status de entrega e leitura de cada mensagem. O campo a assinar e{" "}
          <code className="text-xs">messages</code>.
        </p>
        <code className="mt-3 block overflow-x-auto rounded-lg bg-canvas px-3 py-2 text-xs text-ink">
          {process.env.APP_URL ?? "http://localhost:3000"}/api/webhooks/meta
        </code>
        <p className="mt-2 text-xs text-muted">
          O token de verificacao e o valor de <code>META_WEBHOOK_VERIFY_TOKEN</code> no .env, e a
          validacao da assinatura usa o app secret informado acima.
        </p>
      </Card>
    </div>
  );
}
