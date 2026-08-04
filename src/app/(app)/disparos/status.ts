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
