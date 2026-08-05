import type { BadgeTone } from "@/components/ui";
import type { BroadcastStatus, RecipientStatus } from "@/lib/types";

export const BROADCAST_STATUS_LABEL: Record<BroadcastStatus, string> = {
  draft: "Rascunho",
  queued: "Na fila",
  running: "Enviando",
  paused: "Pausado",
  completed: "Concluido",
  failed: "Falhou",
  canceled: "Cancelado",
};

export const BROADCAST_STATUS_TONE: Record<BroadcastStatus, BadgeTone> = {
  draft: "neutral",
  queued: "info",
  running: "info",
  paused: "warning",
  completed: "success",
  failed: "danger",
  canceled: "neutral",
};

export const RECIPIENT_STATUS_LABEL: Record<RecipientStatus, string> = {
  pending: "Na fila",
  sending: "Enviando",
  sent: "Enviado",
  delivered: "Entregue",
  read: "Lido",
  failed: "Falhou",
};

export const RECIPIENT_STATUS_TONE: Record<RecipientStatus, BadgeTone> = {
  pending: "neutral",
  sending: "info",
  sent: "info",
  delivered: "success",
  read: "success",
  failed: "danger",
};

/**
 * Filtros da lista de destinatarios. Sao os mesmos usados pela tela e pela
 * exportacao em CSV, por isso vivem aqui.
 */
export const RECIPIENT_FILTERS = {
  todos: { label: "Todos", statuses: null },
  falhas: { label: "Nao enviados", statuses: ["failed"] },
  enviados: { label: "Enviados", statuses: ["sent", "delivered", "read"] },
  fila: { label: "Na fila", statuses: ["pending", "sending"] },
} as const satisfies Record<
  string,
  { label: string; statuses: readonly RecipientStatus[] | null }
>;

export type RecipientFilter = keyof typeof RECIPIENT_FILTERS;

export function parseRecipientFilter(value: string | undefined): RecipientFilter {
  return value && value in RECIPIENT_FILTERS ? (value as RecipientFilter) : "todos";
}
