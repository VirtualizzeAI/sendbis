import Link from "next/link";

import { Badge, Card, EmptyState, Table, Td, Th, type BadgeTone } from "@/components/ui";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

import { SyncConnectionsButton } from "./sync-button";

/** Cores por qualidade do numero, como a Meta reporta. */
function qualityTone(quality: string | null): BadgeTone {
  switch ((quality ?? "").toUpperCase()) {
    case "GREEN":
      return "success";
    case "YELLOW":
      return "warning";
    case "RED":
      return "danger";
    default:
      return "neutral";
  }
}

const QUALITY_LABEL: Record<string, string> = {
  GREEN: "Alta",
  YELLOW: "Media",
  RED: "Baixa",
};

export async function ConnectionsTab({ session }: { session: Session }) {
  const supabase = await createClient();
  const canManage = session.role === "owner" || session.role === "admin";

  const [{ data: accounts }, { data: channels }, { data: credentials }] = await Promise.all([
    supabase
      .from("whatsapp_accounts")
      .select("id, waba_id, name, status, currency, synced_at")
      .eq("organization_id", session.organization.id)
      .order("name"),
    supabase
      .from("whatsapp_channels")
      .select("id, whatsapp_account_id, phone_number_id, display_phone_number, verified_name, quality_rating, status")
      .eq("organization_id", session.organization.id)
      .order("display_phone_number"),
    supabase
      .from("meta_credentials")
      .select("last_synced_at")
      .eq("organization_id", session.organization.id)
      .maybeSingle(),
  ]);

  const hasCredentials = Boolean(credentials);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Contas do WhatsApp</h2>
          <p className="text-sm text-muted">
            {credentials?.last_synced_at
              ? `Ultima sincronizacao em ${formatDateTime(credentials.last_synced_at)}.`
              : "Importe as contas da sua Business Manager."}
          </p>
        </div>
        {canManage && hasCredentials ? <SyncConnectionsButton /> : null}
      </div>

      {!hasCredentials ? (
        <Card>
          <EmptyState
            title="Credenciais da Meta nao configuradas"
            description="Cadastre o token da API na aba Meta para listar as contas WhatsApp e os numeros disponiveis."
            action={
              <Link
                href="/configuracoes?aba=meta"
                className="text-sm font-medium text-brand-700 hover:underline"
              >
                Ir para a aba Meta
              </Link>
            }
          />
        </Card>
      ) : (accounts ?? []).length === 0 ? (
        <Card>
          <EmptyState
            title="Nenhuma conta importada ainda"
            description="Clique em Sincronizar para buscar as WABAs e os numeros da Business Manager."
          />
        </Card>
      ) : (
        (accounts ?? []).map((account) => {
          const accountChannels = (channels ?? []).filter(
            (channel) => channel.whatsapp_account_id === account.id,
          );
          return (
            <Card key={account.id}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-ink">{account.name ?? "Conta sem nome"}</p>
                  <p className="text-xs text-muted">
                    WABA {account.waba_id}
                    {account.currency ? ` · ${account.currency}` : ""}
                  </p>
                </div>
                <Badge tone={account.status === "APPROVED" ? "success" : "neutral"}>
                  {account.status ?? "Sem status"}
                </Badge>
              </div>

              {accountChannels.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted">
                  Nenhum numero conectado a esta conta.
                </p>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Numero</Th>
                      <Th>Nome exibido</Th>
                      <Th>Qualidade</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {accountChannels.map((channel) => (
                      <tr key={channel.id}>
                        <Td className="font-medium">{channel.display_phone_number ?? "—"}</Td>
                        <Td>{channel.verified_name ?? "—"}</Td>
                        <Td>
                          <Badge tone={qualityTone(channel.quality_rating)}>
                            {QUALITY_LABEL[(channel.quality_rating ?? "").toUpperCase()] ??
                              channel.quality_rating ??
                              "Sem dado"}
                          </Badge>
                        </Td>
                        <Td>
                          <Badge tone={channel.status === "VERIFIED" ? "success" : "neutral"}>
                            {channel.status ?? "—"}
                          </Badge>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          );
        })
      )}
    </div>
  );
}
