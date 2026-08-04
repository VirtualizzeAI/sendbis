import { NextResponse, type NextRequest } from "next/server";

import { decrypt, verifyMetaSignature } from "@/lib/crypto";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import type { RecipientStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Handshake de verificacao do webhook na Meta. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  const expected = serverEnv.metaWebhookVerifyToken;
  if (mode === "subscribe" && expected && token === expected) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return new NextResponse("forbidden", { status: 403 });
}

interface StatusEvent {
  id: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp?: string;
  errors?: Array<{ code?: number; title?: string; message?: string; error_data?: { details?: string } }>;
}

const STATUS_MAP: Record<StatusEvent["status"], RecipientStatus> = {
  sent: "sent",
  delivered: "delivered",
  read: "read",
  failed: "failed",
};

/** Nunca regride o status: entregue nao volta a ser enviado. */
const STATUS_RANK: Record<RecipientStatus, number> = {
  pending: 0,
  sending: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5,
};

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  const supabase = createAdminClient();

  // A assinatura e validada com o app secret da organizacao dona do numero.
  // Como o payload traz o phone_number_id, resolvemos a org antes de confiar.
  let payload: {
    entry?: Array<{
      changes?: Array<{
        field?: string;
        value?: {
          metadata?: { phone_number_id?: string };
          statuses?: StatusEvent[];
        };
      }>;
    }>;
  };

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "payload invalido" }, { status: 400 });
  }

  const phoneNumberId = payload.entry
    ?.flatMap((entry) => entry.changes ?? [])
    .map((change) => change.value?.metadata?.phone_number_id)
    .find(Boolean);

  if (!phoneNumberId) {
    // Evento sem numero (ex.: atualizacao de template): nada a fazer.
    return NextResponse.json({ received: true });
  }

  const { data: channel } = await supabase
    .from("whatsapp_channels")
    .select("organization_id")
    .eq("phone_number_id", phoneNumberId)
    .maybeSingle();

  if (!channel) return NextResponse.json({ received: true });

  const { data: credentials } = await supabase
    .from("meta_credentials")
    .select("app_secret_ciphertext")
    .eq("organization_id", channel.organization_id)
    .maybeSingle();

  if (credentials?.app_secret_ciphertext) {
    let appSecret: string;
    try {
      appSecret = decrypt(credentials.app_secret_ciphertext);
    } catch {
      return NextResponse.json({ error: "credencial ilegivel" }, { status: 500 });
    }
    if (!verifyMetaSignature(rawBody, signature, appSecret)) {
      return NextResponse.json({ error: "assinatura invalida" }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    // Sem app secret cadastrado nao ha como provar a origem do evento.
    return NextResponse.json({ error: "app secret nao configurado" }, { status: 401 });
  }

  const statuses = (payload.entry ?? [])
    .flatMap((entry) => entry.changes ?? [])
    .filter((change) => change.field === "messages" || change.value?.statuses)
    .flatMap((change) => change.value?.statuses ?? []);

  const touchedBroadcasts = new Set<string>();

  for (const event of statuses) {
    const nextStatus = STATUS_MAP[event.status];
    if (!nextStatus) continue;

    const { data: recipient } = await supabase
      .from("broadcast_recipients")
      .select("id, broadcast_id, status")
      .eq("wamid", event.id)
      .maybeSingle();

    if (!recipient) continue;

    const current = recipient.status as RecipientStatus;
    if (nextStatus !== "failed" && STATUS_RANK[nextStatus] <= STATUS_RANK[current]) {
      continue;
    }

    const error = event.errors?.[0];
    await supabase
      .from("broadcast_recipients")
      .update({
        status: nextStatus,
        ...(error
          ? {
              error_code: error.code ? String(error.code) : null,
              error_message: (error.error_data?.details || error.title || error.message || "").slice(0, 500),
            }
          : {}),
      })
      .eq("id", recipient.id);

    touchedBroadcasts.add(recipient.broadcast_id);
  }

  for (const broadcastId of touchedBroadcasts) {
    await supabase.rpc("refresh_broadcast_counters", { p_broadcast_id: broadcastId });
  }

  return NextResponse.json({ received: true });
}
