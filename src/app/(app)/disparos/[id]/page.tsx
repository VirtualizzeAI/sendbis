import Link from "next/link";
import { notFound } from "next/navigation";

import { TemplatePreview } from "@/components/template-preview";
import { Badge, Button, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { BroadcastStatus, RecipientStatus, TemplateSnapshot } from "@/lib/types";
import { cn, formatDateTime, formatNumber } from "@/lib/utils";

import {
  BROADCAST_STATUS_LABEL,
  RECIPIENT_FILTERS,
  RECIPIENT_STATUS_LABEL,
  RECIPIENT_STATUS_TONE,
  parseRecipientFilter,
} from "../status";
import { BroadcastControls, LiveProgress } from "./live";

export const metadata = { title: "Disparo · Send Bis" };

const PAGE_SIZE = 100;

export default async function BroadcastDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; pagina?: string }>;
}) {
  const { id } = await params;
  const { status: statusParam, pagina } = await searchParams;
  const filter = parseRecipientFilter(statusParam);
  const page = Math.max(1, Number(pagina) || 1);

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

  // Os contadores ja sao mantidos por refresh_broadcast_counters, entao as
  // abas nao precisam de nenhuma query extra.
  const counts: Record<keyof typeof RECIPIENT_FILTERS, number> = {
    todos: broadcast.total_recipients,
    falhas: broadcast.failed_count,
    enviados: broadcast.sent_count,
    fila: Math.max(0, broadcast.total_recipients - broadcast.sent_count - broadcast.failed_count),
  };

  const statuses = RECIPIENT_FILTERS[filter].statuses;
  let query = supabase
    .from("broadcast_recipients")
    .select("id, phone_e164, raw_phone, status, error_code, error_message, attempts, sent_at", {
      count: "exact",
    })
    .eq("broadcast_id", id);

  if (statuses) query = query.in("status", [...statuses]);

  const { data: recipients, count } = await query
    .order("id")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const totalFiltered = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));

  const channel = [broadcast.whatsapp_channels].flat().find(Boolean);
  const template = [broadcast.templates].flat().find(Boolean);
  const author = [broadcast.profiles].flat().find(Boolean);
  const snapshot = broadcast.template_snapshot as TemplateSnapshot | null;

  const filterHref = (next: string) => `/disparos/${id}?status=${next}`;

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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div className="flex flex-wrap gap-1">
              {Object.entries(RECIPIENT_FILTERS).map(([key, config]) => {
                const active = key === filter;
                return (
                  <Link
                    key={key}
                    href={filterHref(key)}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-brand-50 text-brand-800"
                        : "text-muted hover:bg-canvas hover:text-ink",
                    )}
                  >
                    {config.label}
                    <span
                      className={cn(
                        "ml-1.5 tabular-nums",
                        key === "falhas" && counts.falhas > 0 && !active ? "text-red-600" : "",
                      )}
                    >
                      {formatNumber(counts[key as keyof typeof counts])}
                    </span>
                  </Link>
                );
              })}
            </div>

            {totalFiltered > 0 ? (
              <Link href={`/disparos/${id}/exportar?status=${filter}`} prefetch={false}>
                <Button size="sm" variant="secondary">
                  Baixar CSV
                </Button>
              </Link>
            ) : null}
          </div>

          {totalFiltered === 0 ? (
            <EmptyState
              title={
                filter === "falhas"
                  ? "Nenhuma falha neste disparo"
                  : "Nenhum destinatario nesta situacao"
              }
              description={
                filter === "falhas"
                  ? "Todas as mensagens foram aceitas pela Meta."
                  : undefined
              }
            />
          ) : (
            <>
              <Table>
                <thead>
                  <tr>
                    <Th>Telefone</Th>
                    <Th>Na planilha</Th>
                    <Th>Status</Th>
                    <Th>Tentativas</Th>
                    <Th>Enviado em</Th>
                    <Th>Motivo</Th>
                  </tr>
                </thead>
                <tbody>
                  {(recipients ?? []).map((recipient) => (
                    <tr key={recipient.id}>
                      <Td className="font-medium tabular-nums">{recipient.phone_e164}</Td>
                      <Td className="text-muted">{recipient.raw_phone ?? "—"}</Td>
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

              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-xs text-muted">
                  {formatNumber((page - 1) * PAGE_SIZE + 1)}–
                  {formatNumber(Math.min(page * PAGE_SIZE, totalFiltered))} de{" "}
                  {formatNumber(totalFiltered)}
                </span>
                {totalPages > 1 ? (
                  <div className="flex items-center gap-2">
                    <PageLink
                      href={`${filterHref(filter)}&pagina=${page - 1}`}
                      disabled={page <= 1}
                      label="Anterior"
                    />
                    <span className="text-xs text-muted">
                      {page} / {totalPages}
                    </span>
                    <PageLink
                      href={`${filterHref(filter)}&pagina=${page + 1}`}
                      disabled={page >= totalPages}
                      label="Proxima"
                    />
                  </div>
                ) : null}
              </div>
            </>
          )}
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

function PageLink({ href, disabled, label }: { href: string; disabled: boolean; label: string }) {
  if (disabled) {
    return (
      <span className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted opacity-50">
        {label}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className="rounded-lg border border-line px-2.5 py-1 text-xs text-ink transition-colors hover:bg-canvas"
    >
      {label}
    </Link>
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
