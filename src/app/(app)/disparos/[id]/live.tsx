"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Badge, Button, Card, ProgressBar } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import type { BroadcastStatus } from "@/lib/types";
import { formatNumber } from "@/lib/utils";
import {
  cancelBroadcastAction,
  deleteBroadcastAction,
  pauseBroadcastAction,
  resumeBroadcastAction,
  startBroadcastAction,
} from "@/server/actions/broadcasts";

import { BROADCAST_STATUS_TONE } from "../status";

interface Counters {
  status: BroadcastStatus;
  total: number;
  sent: number;
  delivered: number;
  failed: number;
}

/**
 * Contadores do disparo com atualizacao ao vivo.
 * Assina o Realtime do Postgres na linha do broadcast; se o Realtime nao
 * estiver habilitado no projeto, cai para um refresh periodico.
 */
export function LiveProgress({
  broadcastId,
  initial,
  statusLabels,
}: {
  broadcastId: string;
  initial: Counters;
  statusLabels: Record<BroadcastStatus, string>;
}) {
  const router = useRouter();
  const [counters, setCounters] = useState<Counters>(initial);

  useEffect(() => setCounters(initial), [initial]);

  const isActive = counters.status === "running" || counters.status === "queued";

  useEffect(() => {
    if (!isActive) return;

    const supabase = createClient();
    const channel = supabase
      .channel(`broadcast-${broadcastId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "broadcasts", filter: `id=eq.${broadcastId}` },
        (payload) => {
          const row = payload.new as Record<string, unknown>;
          setCounters({
            status: row.status as BroadcastStatus,
            total: Number(row.total_recipients ?? 0),
            sent: Number(row.sent_count ?? 0),
            delivered: Number(row.delivered_count ?? 0),
            failed: Number(row.failed_count ?? 0),
          });
        },
      )
      .subscribe();

    // Rede de seguranca: revalida a pagina periodicamente enquanto envia.
    const interval = setInterval(() => router.refresh(), 15000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [broadcastId, isActive, router]);

  const pending = Math.max(0, counters.total - counters.sent - counters.failed);

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Badge tone={BROADCAST_STATUS_TONE[counters.status]}>{statusLabels[counters.status]}</Badge>
        <span className="text-sm tabular-nums text-muted">
          {formatNumber(counters.sent)} de {formatNumber(counters.total)} enviados
        </span>
      </div>

      <ProgressBar value={counters.sent + counters.failed} total={counters.total} />

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Base" value={counters.total} />
        <Stat label="Enviados" value={counters.sent} />
        {/* Entregue/lido so existe com o webhook da Meta ligado. Sem ele o
            numero ficaria eternamente zerado e pareceria defeito, entao o
            card mostra a fila ate chegar a primeira confirmacao. */}
        {counters.delivered > 0 ? (
          <Stat label="Entregues" value={counters.delivered} />
        ) : (
          <Stat label="Na fila" value={pending} />
        )}
        <Stat
          label="Nao enviados"
          value={counters.failed}
          tone={counters.failed > 0 ? "danger" : undefined}
        />
      </dl>

      {isActive ? (
        <p className="mt-3 text-xs text-muted">
          {formatNumber(pending)} na fila. A tela atualiza sozinha conforme o worker envia.
        </p>
      ) : null}
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "danger" }) {
  return (
    <div className="rounded-lg bg-canvas px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`text-lg font-semibold tabular-nums ${tone === "danger" ? "text-red-600" : "text-ink"}`}>
        {formatNumber(value)}
      </dd>
    </div>
  );
}

export function BroadcastControls({
  broadcastId,
  status,
}: {
  broadcastId: string;
  status: BroadcastStatus;
}) {
  const hidden = <input type="hidden" name="broadcastId" value={broadcastId} />;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "draft" ? (
        <form action={startBroadcastAction}>
          {hidden}
          <Button size="sm" type="submit">
            Iniciar disparo
          </Button>
        </form>
      ) : null}

      {status === "running" || status === "queued" ? (
        <form action={pauseBroadcastAction}>
          {hidden}
          <Button size="sm" variant="secondary" type="submit">
            Pausar
          </Button>
        </form>
      ) : null}

      {status === "paused" ? (
        <form action={resumeBroadcastAction}>
          {hidden}
          <Button size="sm" type="submit">
            Retomar
          </Button>
        </form>
      ) : null}

      {["draft", "queued", "running", "paused"].includes(status) ? (
        <form
          action={cancelBroadcastAction}
          onSubmit={(event) => {
            if (!confirm("Cancelar o disparo? As mensagens ainda na fila nao serao enviadas.")) {
              event.preventDefault();
            }
          }}
        >
          {hidden}
          <Button size="sm" variant="danger" type="submit">
            Cancelar
          </Button>
        </form>
      ) : (
        <form
          action={deleteBroadcastAction}
          onSubmit={(event) => {
            if (!confirm("Excluir este disparo e todo o historico dele?")) event.preventDefault();
          }}
        >
          {hidden}
          <Button size="sm" variant="danger" type="submit">
            Excluir
          </Button>
        </form>
      )}
    </div>
  );
}
