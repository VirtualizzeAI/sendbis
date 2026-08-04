/**
 * Worker de disparo.
 *
 * Consome a fila que vive no proprio Postgres (broadcast_recipients), respeita
 * o limite de mensagens por segundo da Meta e reenfileira com backoff quando o
 * erro e transitorio. Como todo o estado esta no banco, reiniciar o container
 * retoma exatamente de onde parou.
 *
 *   npm run worker
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { decrypt } from "@/lib/crypto";
import { serverEnv } from "@/lib/env";
import { MetaApiError, MetaClient } from "@/lib/meta/client";
import { buildSendComponents } from "@/lib/meta/templates";
import type { ClaimedRecipient } from "@/lib/types";

const BATCH_SIZE = serverEnv.workerBatchSize;
const POLL_INTERVAL_MS = serverEnv.workerPollIntervalMs;
const MESSAGES_PER_SECOND = Math.max(1, serverEnv.messagesPerSecond);
const MAX_ATTEMPTS = Math.max(1, serverEnv.maxAttempts);

let running = true;
/** Ids reivindicados na rodada atual, devolvidos a fila em caso de SIGTERM. */
const inFlight = new Set<number>();

function log(message: string, extra?: Record<string, unknown>) {
  const stamp = new Date().toISOString();
  console.log(`[${stamp}] ${message}${extra ? ` ${JSON.stringify(extra)}` : ""}`);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Backoff exponencial com teto de 15 minutos. */
function backoffMs(attempts: number): number {
  return Math.min(15 * 60_000, 2 ** attempts * 30_000);
}

function supabaseAdmin(): SupabaseClient {
  return createClient(serverEnv.supabaseUrl, serverEnv.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** Promove disparos da fila para "enviando". */
async function promoteQueuedBroadcasts(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase
    .from("broadcasts")
    .update({ status: "running", started_at: new Date().toISOString() })
    .eq("status", "queued")
    .select("id");

  if (error) {
    log("erro ao promover disparos da fila", { error: error.message });
    return 0;
  }
  if (data?.length) log(`${data.length} disparo(s) iniciados`);
  return data?.length ?? 0;
}

/**
 * Disparos pausados/cancelados podem deixar linhas presas em "sending" se o
 * worker morreu no meio. Devolve a fila o que ficou parado por mais de 5 min.
 */
async function requeueStaleSending(supabase: SupabaseClient) {
  const cutoff = new Date(Date.now() - 5 * 60_000).toISOString();
  await supabase
    .from("broadcast_recipients")
    .update({ status: "pending", next_attempt_at: new Date().toISOString() })
    .eq("status", "sending")
    .lt("updated_at", cutoff);
}

async function claimBatch(supabase: SupabaseClient): Promise<ClaimedRecipient[]> {
  const { data, error } = await supabase.rpc("claim_broadcast_batch", { p_limit: BATCH_SIZE });
  if (error) {
    log("erro ao reivindicar lote", { error: error.message });
    return [];
  }
  return (data ?? []) as ClaimedRecipient[];
}

async function markSent(supabase: SupabaseClient, recipientId: number, wamid: string | null) {
  await supabase
    .from("broadcast_recipients")
    .update({
      status: "sent",
      wamid,
      sent_at: new Date().toISOString(),
      error_code: null,
      error_message: null,
    })
    .eq("id", recipientId);
}

async function markFailed(
  supabase: SupabaseClient,
  recipient: ClaimedRecipient,
  code: string | null,
  message: string,
) {
  await supabase
    .from("broadcast_recipients")
    .update({
      status: "failed",
      attempts: recipient.attempts + 1,
      error_code: code,
      error_message: message.slice(0, 500),
    })
    .eq("id", recipient.recipient_id);
}

async function requeue(
  supabase: SupabaseClient,
  recipient: ClaimedRecipient,
  code: string | null,
  message: string,
) {
  const attempts = recipient.attempts + 1;

  if (attempts >= MAX_ATTEMPTS) {
    await markFailed(supabase, recipient, code, `${message} (apos ${attempts} tentativas)`);
    return;
  }

  await supabase
    .from("broadcast_recipients")
    .update({
      status: "pending",
      attempts,
      error_code: code,
      error_message: message.slice(0, 500),
      next_attempt_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
    })
    .eq("id", recipient.recipient_id);
}

async function sendOne(supabase: SupabaseClient, recipient: ClaimedRecipient) {
  const snapshot = recipient.template_snapshot;
  if (!snapshot) {
    await markFailed(supabase, recipient, "no_template", "Disparo sem snapshot de template.");
    return;
  }

  try {
    const client = new MetaClient({
      accessToken: decrypt(recipient.access_token_ciphertext),
      graphVersion: recipient.graph_version ?? undefined,
    });

    const wamid = await client.sendTemplateMessage({
      phoneNumberId: recipient.phone_number_id,
      to: recipient.phone_e164.replace(/^\+/, ""),
      templateName: snapshot.name,
      language: snapshot.language,
      components: buildSendComponents(snapshot, recipient.variables ?? {}),
    });

    await markSent(supabase, recipient.recipient_id, wamid);
  } catch (error) {
    if (error instanceof MetaApiError) {
      const code = error.code ? String(error.code) : null;
      if (error.retryable) {
        await requeue(supabase, recipient, code, error.message);
      } else {
        await markFailed(supabase, recipient, code, error.message);
      }
      return;
    }
    // Erro de rede ou de decifragem: vale uma nova tentativa.
    await requeue(
      supabase,
      recipient,
      "worker_error",
      error instanceof Error ? error.message : "Erro desconhecido no worker",
    );
  }
}

/** Envia o lote em janelas de 1s para nao estourar o rate limit da Meta. */
async function processBatch(supabase: SupabaseClient, batch: ClaimedRecipient[]) {
  for (let index = 0; index < batch.length; index += MESSAGES_PER_SECOND) {
    if (!running) break;

    const window = batch.slice(index, index + MESSAGES_PER_SECOND);
    const startedAt = Date.now();

    await Promise.all(
      window.map(async (recipient) => {
        inFlight.add(recipient.recipient_id);
        try {
          await sendOne(supabase, recipient);
        } finally {
          inFlight.delete(recipient.recipient_id);
        }
      }),
    );

    const elapsed = Date.now() - startedAt;
    if (elapsed < 1000 && index + MESSAGES_PER_SECOND < batch.length) {
      await sleep(1000 - elapsed);
    }
  }
}

async function refreshCounters(supabase: SupabaseClient, broadcastIds: Set<string>) {
  for (const broadcastId of broadcastIds) {
    const { error } = await supabase.rpc("refresh_broadcast_counters", { p_broadcast_id: broadcastId });
    if (error) log("erro ao atualizar contadores", { broadcastId, error: error.message });
  }
}

async function main() {
  log("worker iniciado", {
    batchSize: BATCH_SIZE,
    messagesPerSecond: MESSAGES_PER_SECOND,
    maxAttempts: MAX_ATTEMPTS,
    pollIntervalMs: POLL_INTERVAL_MS,
  });

  const supabase = supabaseAdmin();
  let idleTicks = 0;

  while (running) {
    try {
      await promoteQueuedBroadcasts(supabase);

      // Barato o bastante para rodar a cada ~1 minuto de ociosidade.
      if (idleTicks % 20 === 0) await requeueStaleSending(supabase);

      const batch = await claimBatch(supabase);

      if (batch.length === 0) {
        idleTicks += 1;
        await sleep(POLL_INTERVAL_MS);
        continue;
      }

      idleTicks = 0;
      log(`processando lote de ${batch.length} mensagem(ns)`);
      await processBatch(supabase, batch);
      await refreshCounters(supabase, new Set(batch.map((item) => item.broadcast_id)));
    } catch (error) {
      log("erro no ciclo do worker", {
        error: error instanceof Error ? error.message : String(error),
      });
      await sleep(POLL_INTERVAL_MS);
    }
  }

  log("worker encerrado");
}

/** Encerramento limpo: devolve para a fila o que ficou reivindicado. */
async function shutdown(signal: string) {
  if (!running) return;
  running = false;
  log(`recebido ${signal}, encerrando`);

  if (inFlight.size > 0) {
    const supabase = supabaseAdmin();
    await supabase
      .from("broadcast_recipients")
      .update({ status: "pending", next_attempt_at: new Date().toISOString() })
      .in("id", [...inFlight]);
    log(`${inFlight.size} mensagem(ns) devolvidas para a fila`);
  }

  setTimeout(() => process.exit(0), 500);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

main().catch((error) => {
  console.error("worker falhou:", error);
  process.exit(1);
});
