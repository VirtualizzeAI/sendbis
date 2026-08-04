"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireSession } from "@/lib/auth";
import { MetaApiError } from "@/lib/meta/client";
import {
  TEMPLATE_LIMITS,
  getTemplateVariables,
  isValidTemplateName,
  normalizeTemplateName,
  validateBodyEdges,
  validateVariableSequence,
} from "@/lib/meta/templates";
import { createClient } from "@/lib/supabase/server";
import type { TemplateButton, TemplateComponent } from "@/lib/types";
import { getMetaClient } from "@/server/meta";

export interface ActionState {
  error?: string;
  success?: string;
}

function fail(error: unknown): ActionState {
  if (error instanceof MetaApiError) return { error: `Meta: ${error.message}` };
  return { error: error instanceof Error ? error.message : "Erro inesperado." };
}

const buttonSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("QUICK_REPLY"), text: z.string().min(1).max(TEMPLATE_LIMITS.buttonText) }),
  z.object({
    type: z.literal("URL"),
    text: z.string().min(1).max(TEMPLATE_LIMITS.buttonText),
    url: z.string().url("Informe uma URL valida no botao."),
  }),
  z.object({
    type: z.literal("PHONE_NUMBER"),
    text: z.string().min(1).max(TEMPLATE_LIMITS.buttonText),
    phone_number: z.string().min(5, "Informe o telefone do botao em formato internacional."),
  }),
]);

const templateSchema = z.object({
  whatsappAccountId: z.string().uuid("Selecione a conta WhatsApp."),
  name: z.string().min(1, "Informe o nome do template."),
  language: z.string().min(2),
  category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION"]),
  header: z.string().max(TEMPLATE_LIMITS.headerText).optional(),
  body: z.string().min(1, "O corpo da mensagem e obrigatorio.").max(TEMPLATE_LIMITS.bodyText),
  footer: z.string().max(TEMPLATE_LIMITS.footerText).optional(),
  samples: z.array(z.string()).default([]),
  buttons: z.array(buttonSchema).default([]),
});

export type TemplateInput = z.infer<typeof templateSchema>;

/** Monta o array `components` no formato da Graph API e valida as regras da Meta. */
function buildComponents(input: TemplateInput): { components: TemplateComponent[] } | { error: string } {
  const sequenceError = validateVariableSequence(input.body);
  if (sequenceError) return { error: sequenceError };

  const edgeError = validateBodyEdges(input.body);
  if (edgeError) return { error: edgeError };

  const components: TemplateComponent[] = [];

  if (input.header?.trim()) {
    if (/\{\{\s*\d+\s*\}\}/.test(input.header)) {
      return { error: "O cabecalho nao aceita variaveis nesta versao. Use texto fixo." };
    }
    components.push({ type: "HEADER", format: "TEXT", text: input.header.trim() });
  }

  const uniqueCount = new Set(
    [...input.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => match[1]),
  ).size;

  const body: TemplateComponent = { type: "BODY", text: input.body.trim() };
  if (uniqueCount > 0) {
    const samples = input.samples.slice(0, uniqueCount).map((sample) => sample.trim());
    if (samples.length < uniqueCount || samples.some((sample) => sample === "")) {
      return {
        error: "Preencha um exemplo para cada variavel. A Meta rejeita templates sem exemplos.",
      };
    }
    body.example = { body_text: [samples] };
  }
  components.push(body);

  if (input.footer?.trim()) {
    components.push({ type: "FOOTER", text: input.footer.trim() });
  }

  if (input.buttons.length > 0) {
    const quickReplies = input.buttons.filter((b) => b.type === "QUICK_REPLY").length;
    const callToActions = input.buttons.length - quickReplies;

    if (quickReplies > TEMPLATE_LIMITS.quickReplyButtons) {
      return { error: `Maximo de ${TEMPLATE_LIMITS.quickReplyButtons} botoes de resposta rapida.` };
    }
    if (callToActions > TEMPLATE_LIMITS.callToActionButtons) {
      return { error: `Maximo de ${TEMPLATE_LIMITS.callToActionButtons} botoes de acao (URL/telefone).` };
    }
    // A Meta nao aceita misturar resposta rapida com botoes de acao.
    if (quickReplies > 0 && callToActions > 0) {
      return {
        error: "Nao e possivel combinar botoes de resposta rapida com botoes de URL/telefone.",
      };
    }
    components.push({ type: "BUTTONS", buttons: input.buttons as TemplateButton[] });
  }

  return { components };
}

function parseFormData(formData: FormData): TemplateInput | { error: string } {
  const buttons: unknown[] = [];
  const buttonTypes = formData.getAll("buttonType").map(String);
  const buttonTexts = formData.getAll("buttonText").map(String);
  const buttonValues = formData.getAll("buttonValue").map(String);

  buttonTypes.forEach((type, index) => {
    const text = (buttonTexts[index] ?? "").trim();
    const value = (buttonValues[index] ?? "").trim();
    if (!text) return;
    if (type === "URL") buttons.push({ type, text, url: value });
    else if (type === "PHONE_NUMBER") buttons.push({ type, text, phone_number: value });
    else buttons.push({ type: "QUICK_REPLY", text });
  });

  const parsed = templateSchema.safeParse({
    whatsappAccountId: String(formData.get("whatsappAccountId") ?? ""),
    name: normalizeTemplateName(String(formData.get("name") ?? "")),
    language: String(formData.get("language") ?? "pt_BR"),
    category: String(formData.get("category") ?? "MARKETING"),
    header: String(formData.get("header") ?? ""),
    body: String(formData.get("body") ?? ""),
    footer: String(formData.get("footer") ?? ""),
    samples: formData.getAll("sample").map(String),
    buttons,
  });

  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!isValidTemplateName(parsed.data.name)) {
    return { error: "Nome invalido. Use apenas letras minusculas, numeros e underline." };
  }
  return parsed.data;
}

export async function createTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await requireSession();
    const input = parseFormData(formData);
    if ("error" in input) return input;

    const built = buildComponents(input);
    if ("error" in built) return built;

    const supabase = await createClient();
    const { data: account } = await supabase
      .from("whatsapp_accounts")
      .select("id, waba_id")
      .eq("id", input.whatsappAccountId)
      .eq("organization_id", session.organization.id)
      .single();

    if (!account) return { error: "Conta WhatsApp nao encontrada nesta organizacao." };

    const { client } = await getMetaClient(session.organization.id);
    const created = await client.createTemplate(account.waba_id, {
      name: input.name,
      language: input.language,
      category: input.category,
      components: built.components,
    });

    const { error } = await supabase.from("templates").insert({
      organization_id: session.organization.id,
      whatsapp_account_id: account.id,
      meta_template_id: created.id,
      name: input.name,
      language: input.language,
      category: created.category ?? input.category,
      status: created.status ?? "PENDING",
      components: built.components,
      variables: getTemplateVariables(built.components),
      created_by: session.user.id,
      synced_at: new Date().toISOString(),
    });

    if (error) {
      return {
        error: `Template criado na Meta, mas nao foi salvo localmente: ${error.message}. Use Sincronizar para importa-lo.`,
      };
    }

    revalidatePath("/templates");
    return { success: `Template "${input.name}" enviado para analise da Meta.` };
  } catch (error) {
    return fail(error);
  }
}

/** A Meta permite editar componentes e categoria; nome e idioma sao imutaveis. */
export async function updateTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const session = await requireSession();
    const templateId = String(formData.get("templateId") ?? "");
    const input = parseFormData(formData);
    if ("error" in input) return input;

    const built = buildComponents(input);
    if ("error" in built) return built;

    const supabase = await createClient();
    const { data: template } = await supabase
      .from("templates")
      .select("id, meta_template_id, name, language")
      .eq("id", templateId)
      .eq("organization_id", session.organization.id)
      .single();

    if (!template) return { error: "Template nao encontrado." };
    if (!template.meta_template_id) {
      return { error: "Template sem ID na Meta. Sincronize antes de editar." };
    }

    const { client } = await getMetaClient(session.organization.id);
    await client.updateTemplate(template.meta_template_id, {
      category: input.category,
      components: built.components,
    });

    await supabase
      .from("templates")
      .update({
        category: input.category,
        components: built.components,
        variables: getTemplateVariables(built.components),
        status: "PENDING",
        rejected_reason: null,
        synced_at: new Date().toISOString(),
      })
      .eq("id", template.id);

    revalidatePath("/templates");
    return { success: "Template atualizado e reenviado para analise." };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteTemplateAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const supabase = await createClient();
  const templateId = String(formData.get("templateId") ?? "");

  const { data: template } = await supabase
    .from("templates")
    .select("id, name, meta_template_id, whatsapp_accounts(waba_id)")
    .eq("id", templateId)
    .eq("organization_id", session.organization.id)
    .single();

  if (!template) return;

  const wabaId = [template.whatsapp_accounts].flat().find(Boolean)?.waba_id;
  if (wabaId) {
    try {
      const { client } = await getMetaClient(session.organization.id);
      await client.deleteTemplate(wabaId, template.name, template.meta_template_id);
    } catch {
      // Template ja removido na Meta: seguimos apagando o registro local.
    }
  }

  await supabase.from("templates").delete().eq("id", template.id);
  revalidatePath("/templates");
}

/** Reimporta nome, categoria, status e componentes de todos os templates da Meta. */
export async function syncTemplatesAction(): Promise<ActionState> {
  try {
    const session = await requireSession();
    const supabase = await createClient();

    const { data: accounts } = await supabase
      .from("whatsapp_accounts")
      .select("id, waba_id")
      .eq("organization_id", session.organization.id);

    if (!accounts?.length) {
      return { error: "Nenhuma conta WhatsApp importada. Sincronize as conexoes primeiro." };
    }

    const { client } = await getMetaClient(session.organization.id);
    let total = 0;

    for (const account of accounts) {
      const templates = await client.listTemplates(account.waba_id);
      total += templates.length;

      for (const template of templates) {
        await supabase.from("templates").upsert(
          {
            organization_id: session.organization.id,
            whatsapp_account_id: account.id,
            meta_template_id: template.id,
            name: template.name,
            language: template.language,
            category: template.category,
            status: template.status,
            components: template.components ?? [],
            variables: getTemplateVariables(template.components ?? []),
            rejected_reason: template.rejected_reason ?? null,
            synced_at: new Date().toISOString(),
          },
          { onConflict: "organization_id,whatsapp_account_id,name,language" },
        );
      }
    }

    revalidatePath("/templates");
    return { success: `${total} template(s) sincronizados com a Meta.` };
  } catch (error) {
    return fail(error);
  }
}
