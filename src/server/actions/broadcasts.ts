"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireSession } from "@/lib/auth";
import { serverEnv } from "@/lib/env";
import { getTemplateVariables } from "@/lib/meta/templates";
import { buildRecipients, parseSpreadsheet } from "@/lib/spreadsheet";
import { createClient } from "@/lib/supabase/server";
import type { BroadcastStatus, ColumnMapping, TemplateComponent } from "@/lib/types";

export interface ActionState {
  error?: string;
  success?: string;
}

/** Retorno do upload: cabecalhos + amostra para montar o mapeamento na tela. */
export interface SheetPreview {
  error?: string;
  fileName?: string;
  headers?: string[];
  sampleRows?: Record<string, string>[];
  totalRows?: number;
  /** Planilha inteira, devolvida ao cliente para reenvio no passo final. */
  rows?: Record<string, string>[];
}

const MAX_ROWS = 100_000;

/**
 * Le a planilha enviada e devolve o preview das colunas.
 * A leitura acontece no servidor para aceitar qualquer formato sem depender
 * do navegador.
 */
export async function previewSpreadsheetAction(formData: FormData): Promise<SheetPreview> {
  try {
    await requireSession();
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { error: "Selecione um arquivo de planilha." };
    }

    const parsed = await parseSpreadsheet(file);
    if (parsed.rows.length === 0) {
      return { error: "A planilha nao tem nenhuma linha de dados alem do cabecalho." };
    }
    if (parsed.rows.length > MAX_ROWS) {
      return { error: `A planilha tem ${parsed.rows.length} linhas. O limite por disparo e ${MAX_ROWS}.` };
    }

    return {
      fileName: file.name,
      headers: parsed.headers,
      sampleRows: parsed.rows.slice(0, 20),
      totalRows: parsed.rows.length,
      rows: parsed.rows,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Nao foi possivel ler a planilha." };
  }
}

const createSchema = z.object({
  name: z.string().min(2, "Informe um nome para o disparo."),
  templateId: z.string().uuid("Selecione um template."),
  channelId: z.string().uuid("Selecione o canal de envio."),
  fileName: z.string().optional(),
  mapping: z.object({
    phone: z.string().min(1, "Selecione a coluna com os telefones."),
    variables: z.record(
      z.object({ type: z.enum(["column", "static"]), value: z.string() }),
    ),
  }),
  rows: z.array(z.record(z.string())).min(1, "Nenhuma linha para enviar."),
  startNow: z.boolean().default(true),
});

export interface CreateBroadcastResult {
  error?: string;
  broadcastId?: string;
  queued?: number;
  invalid?: number;
  duplicates?: number;
}

/**
 * Cria o disparo e enfileira os destinatarios.
 * O template e "congelado" em template_snapshot para que uma alteracao
 * posterior nao mude o conteudo de um envio em andamento.
 */
export async function createBroadcastAction(
  payload: z.input<typeof createSchema>,
): Promise<CreateBroadcastResult> {
  const session = await requireSession();
  const parsed = createSchema.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { name, templateId, channelId, fileName, mapping, rows, startNow } = parsed.data;
  const supabase = await createClient();

  const { data: template } = await supabase
    .from("templates")
    .select("id, name, language, category, status, components")
    .eq("id", templateId)
    .eq("organization_id", session.organization.id)
    .maybeSingle();

  if (!template) return { error: "Template nao encontrado." };
  if (template.status !== "APPROVED") {
    return { error: "Somente templates aprovados pela Meta podem ser disparados." };
  }

  const { data: channel } = await supabase
    .from("whatsapp_channels")
    .select("id")
    .eq("id", channelId)
    .eq("organization_id", session.organization.id)
    .maybeSingle();

  if (!channel) return { error: "Canal de envio nao encontrado." };

  // Toda variavel do template precisa de origem definida.
  const templateVariables = getTemplateVariables((template.components ?? []) as TemplateComponent[]);
  for (const variable of templateVariables) {
    const source = mapping.variables[String(variable.index)];
    if (!source || (source.type === "column" && !source.value)) {
      return { error: `Defina a origem da variavel {{${variable.index}}}.` };
    }
  }

  const built = buildRecipients(rows, mapping, serverEnv.defaultCountry);
  if (built.recipients.length === 0) {
    return {
      error: `Nenhum telefone valido encontrado na coluna "${mapping.phone}". Confira se a coluna selecionada e a correta.`,
    };
  }

  const { data: broadcast, error: broadcastError } = await supabase
    .from("broadcasts")
    .insert({
      organization_id: session.organization.id,
      name,
      template_id: template.id,
      channel_id: channel.id,
      created_by: session.user.id,
      status: "draft" as BroadcastStatus,
      template_snapshot: {
        name: template.name,
        language: template.language,
        category: template.category,
        components: template.components ?? [],
      },
      column_mapping: mapping as ColumnMapping,
      source_file_name: fileName ?? null,
      total_recipients: built.recipients.length,
    })
    .select("id")
    .single();

  if (broadcastError || !broadcast) {
    return { error: `Nao foi possivel criar o disparo: ${broadcastError?.message}` };
  }

  // Insercao em blocos: uma base grande estoura o limite de payload de uma vez so.
  const CHUNK = 500;
  for (let index = 0; index < built.recipients.length; index += CHUNK) {
    const chunk = built.recipients.slice(index, index + CHUNK).map((recipient) => ({
      broadcast_id: broadcast.id,
      organization_id: session.organization.id,
      ...recipient,
    }));

    const { error } = await supabase.from("broadcast_recipients").insert(chunk);
    if (error) {
      await supabase.from("broadcasts").delete().eq("id", broadcast.id);
      return { error: `Falha ao gravar os destinatarios: ${error.message}` };
    }
  }

  await supabase
    .from("broadcasts")
    .update({ status: startNow ? "queued" : "draft" })
    .eq("id", broadcast.id);

  revalidatePath("/disparos");
  revalidatePath("/dashboard");

  return {
    broadcastId: broadcast.id,
    queued: built.recipients.length,
    invalid: built.invalidCount,
    duplicates: built.duplicateCount,
  };
}

async function setBroadcastStatus(broadcastId: string, status: BroadcastStatus) {
  const session = await requireSession();
  const supabase = await createClient();

  await supabase
    .from("broadcasts")
    .update({ status, ...(status === "running" ? { started_at: new Date().toISOString() } : {}) })
    .eq("id", broadcastId)
    .eq("organization_id", session.organization.id);

  revalidatePath("/disparos");
  revalidatePath(`/disparos/${broadcastId}`);
}

export async function startBroadcastAction(formData: FormData): Promise<void> {
  await setBroadcastStatus(String(formData.get("broadcastId")), "queued");
}

export async function pauseBroadcastAction(formData: FormData): Promise<void> {
  await setBroadcastStatus(String(formData.get("broadcastId")), "paused");
}

export async function resumeBroadcastAction(formData: FormData): Promise<void> {
  await setBroadcastStatus(String(formData.get("broadcastId")), "queued");
}

/** Cancela o disparo e descarta o que ainda nao saiu. */
export async function cancelBroadcastAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const supabase = await createClient();
  const broadcastId = String(formData.get("broadcastId"));

  const { data: broadcast } = await supabase
    .from("broadcasts")
    .select("id")
    .eq("id", broadcastId)
    .eq("organization_id", session.organization.id)
    .maybeSingle();

  if (!broadcast) return;

  await supabase
    .from("broadcast_recipients")
    .update({ status: "failed", error_message: "Disparo cancelado" })
    .eq("broadcast_id", broadcast.id)
    .in("status", ["pending"]);

  await supabase
    .from("broadcasts")
    .update({ status: "canceled", completed_at: new Date().toISOString() })
    .eq("id", broadcast.id);

  revalidatePath("/disparos");
  revalidatePath(`/disparos/${broadcastId}`);
}

export async function deleteBroadcastAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const supabase = await createClient();

  await supabase
    .from("broadcasts")
    .delete()
    .eq("id", String(formData.get("broadcastId")))
    .eq("organization_id", session.organization.id);

  revalidatePath("/disparos");
  revalidatePath("/dashboard");
}
