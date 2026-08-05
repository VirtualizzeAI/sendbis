import { NextResponse, type NextRequest } from "next/server";

import { requireSession } from "@/lib/auth";
import { csvFileName, toCsv } from "@/lib/csv";
import { getTemplateVariables } from "@/lib/meta/templates";
import { createClient } from "@/lib/supabase/server";
import type { RecipientStatus, TemplateSnapshot } from "@/lib/types";

import { RECIPIENT_FILTERS, RECIPIENT_STATUS_LABEL, parseRecipientFilter } from "../../status";

export const dynamic = "force-dynamic";

const CHUNK = 1000;
const MAX_ROWS = 100_000;

/**
 * Exporta os destinatarios do disparo em CSV, respeitando o filtro da tela.
 *
 * O arquivo traz uma coluna por variavel do template, para que a exportacao
 * dos nao enviados possa ser reenviada como base de um novo disparo sem
 * precisar cruzar planilhas na mao.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const filter = parseRecipientFilter(request.nextUrl.searchParams.get("status") ?? undefined);

  const session = await requireSession();
  const supabase = await createClient();

  const { data: broadcast } = await supabase
    .from("broadcasts")
    .select("id, name, template_snapshot")
    .eq("id", id)
    .eq("organization_id", session.organization.id)
    .maybeSingle();

  if (!broadcast) {
    return new NextResponse("Disparo nao encontrado.", { status: 404 });
  }

  const snapshot = broadcast.template_snapshot as TemplateSnapshot | null;
  const variables = snapshot ? getTemplateVariables(snapshot.components) : [];

  const headers = [
    "Telefone",
    "Telefone na planilha",
    "Status",
    "Tentativas",
    "Codigo do erro",
    "Motivo",
    "Enviado em",
    ...variables.map((variable) => `Variavel ${variable.index}`),
  ];

  const statuses = RECIPIENT_FILTERS[filter].statuses;
  const rows: unknown[][] = [];

  for (let offset = 0; offset < MAX_ROWS; offset += CHUNK) {
    let query = supabase
      .from("broadcast_recipients")
      .select("phone_e164, raw_phone, status, error_code, error_message, attempts, sent_at, variables")
      .eq("broadcast_id", broadcast.id);

    if (statuses) query = query.in("status", [...statuses]);

    const { data, error } = await query.order("id").range(offset, offset + CHUNK - 1);
    if (error) return new NextResponse(`Erro ao exportar: ${error.message}`, { status: 500 });
    if (!data?.length) break;

    for (const recipient of data) {
      const values = (recipient.variables ?? {}) as Record<string, string>;
      rows.push([
        recipient.phone_e164,
        recipient.raw_phone ?? "",
        RECIPIENT_STATUS_LABEL[recipient.status as RecipientStatus] ?? recipient.status,
        recipient.attempts,
        recipient.error_code ?? "",
        recipient.error_message ?? "",
        recipient.sent_at ? new Date(recipient.sent_at).toLocaleString("pt-BR") : "",
        ...variables.map((variable) => values[String(variable.index)] ?? ""),
      ]);
    }

    if (data.length < CHUNK) break;
  }

  const fileName = csvFileName(broadcast.name, RECIPIENT_FILTERS[filter].label);

  return new NextResponse(toCsv(headers, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
