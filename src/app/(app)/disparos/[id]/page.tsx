import Link from "next/link";
import { notFound } from "next/navigation";

import { TemplatePreview } from "@/components/template-preview";
import { Badge, Card, PageHeader, Table, Td, Th } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { BroadcastStatus, RecipientStatus, TemplateSnapshot } from "@/lib/types";
import { formatDateTime, formatNumber } from "@/lib/utils";

import { BROADCAST_STATUS_LABEL, RECIPIENT_STATUS_LABEL, RECIPIENT_STATUS_TONE } from "../status";
import { BroadcastControls, LiveProgress } from "./live";

export const metadata = { title: "Disparo · Send Bis" };

export default async function BroadcastDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const supabase = await createClient();

  const { data: broadcast } = await supabase
    .from("broadcasts")
    .select(
      `id, name, status, total_recipients, sent_count, delivered_count, failed_count,
       source_file_name, template_snapshot, column_mapping, error_message,
       created_at, started_at, completed_at,
       templates(name, category), whatsapp_channels(display_phone_number, verified_name),
       profiles:created_by(full_name, email)`,
    )
    .eq("id", id)
    .eq("organization_id", session.organization.id)
    .maybeSingle();

  if (!broadcast) notFound();

  const { data: recipients } = await supabase
    .from("broadcast_recipients")
    .select("id, phone_e164, status, error_code, error_message, attempts, sent_at")
    .eq("broadcast_id", id)
    .order("id")
    .limit(200);

  const { count: failedCount } = await supabase
    .from("broadcast_recipients")
    .select("id", { count: "exact", head: true })
    .eq("broadcast_id", id)
    .eq("status", "failed");

  const channel = [broadcast.whatsapp_channels].flat().find(Boolean);
  const template = [broadcast.templates].flat().find(Boolean);
  const author = [broadcast.profiles].flat().find(Boolean);
  const snapshot = broadcast.template_snapshot as TemplateSnapshot | null;

  return (
    <>
      <PageHeader
        title={broadcast.name}
        description={`${template?.name ?? "Template removido"} · ${
          channel?.display_phone_number ?? "canal removido"
        }`}
        action={
          <div className="flex items-center gap-2">
            <Link href="/disparos" className="text-sm font-medium text-muted hover:text-ink">
              Voltar
            </Link>
            <BroadcastControls broadcastId={broadcast.id} status={broadcast.status as BroadcastStatus} />
          </div>
        }
      />

      {broadcast.error_message ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {broadcast.error_message}
        </div>
      ) : null}

      <LiveProgress
        broadcastId={broadcast.id}
        initial={{
          status: broadcast.status as BroadcastStatus,
          total: broadcast.total_recipients,
          sent: broadcast.sent_count,
          delivered: broadcast.delivered_count,
          failed: broadcast.failed_count,
        }}
        statusLabels={BROADCAST_STATUS_LABEL}
      />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-base font-semibold text-ink">Destinatarios</h2>
            <span className="text-xs text-muted">
              Mostrando {(recipients ?? []).length} de {formatNumber(broadcast.total_recipients)}
              {(failedCount ?? 0) > 0 ? ` · ${formatNumber(failedCount ?? 0)} com falha` : ""}
            </span>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Telefone</Th>
                <Th>Status</Th>
                <Th>Tentativas</Th>
                <Th>Enviado em</Th>
                <Th>Erro</Th>
              </tr>
            </thead>
            <tbody>
              {(recipients ?? []).map((recipient) => (
                <tr key={recipient.id}>
                  <Td className="font-medium tabular-nums">{recipient.phone_e164}</Td>
                  <Td>
                    <Badge tone={RECIPIENT_STATUS_TONE[recipient.status as RecipientStatus]}>
                      {RECIPIENT_STATUS_LABEL[recipient.status as RecipientStatus]}
                    </Badge>
                  </Td>
                  <Td className="text-muted">{recipient.attempts}</Td>
                  <Td className="whitespace-nowrap text-muted">{formatDateTime(recipient.sent_at)}</Td>
                  <Td className="max-w-xs text-xs text-red-600">
                    {recipient.error_message
                      ? `${recipient.error_code ? `[${recipient.error_code}] ` : ""}${recipient.error_message}`
                      : "—"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold text-ink">Resumo</h2>
            <dl className="space-y-2 text-sm">
              <Row label="Criado por" value={author?.full_name ?? author?.email ?? "—"} />
              <Row label="Criado em" value={formatDateTime(broadcast.created_at)} />
              <Row label="Iniciado em" value={formatDateTime(broadcast.started_at)} />
              <Row label="Concluido em" value={formatDateTime(broadcast.completed_at)} />
              <Row label="Planilha" value={broadcast.source_file_name ?? "—"} />
              <Row label="Canal" value={channel?.verified_name ?? channel?.display_phone_number ?? "—"} />
            </dl>
          </Card>

          {snapshot ? (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-ink">Mensagem enviada</h2>
              <TemplatePreview
                components={snapshot.components}
                values={Object.fromEntries(
                  Object.entries(
                    (broadcast.column_mapping as { variables?: Record<string, { value: string }> })
                      ?.variables ?? {},
                  ).map(([index, source]) => [index, source.value || `{{${index}}}`]),
                )}
              />
              <p className="mt-2 text-xs text-muted">
                Os valores mostrados sao as colunas mapeadas; cada contato recebe os proprios dados.
              </p>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium text-ink">{value}</dd>
    </div>
  );
}
