import type { TemplateComponent, TemplateSnapshot, TemplateVariable } from "@/lib/types";

/**
 * Regras de template da Meta aplicadas no nosso lado, para o usuario descobrir
 * o problema no formulario em vez de levar rejeicao depois da submissao.
 */
export const TEMPLATE_LIMITS = {
  headerText: 60,
  bodyText: 1024,
  footerText: 60,
  buttonText: 25,
  quickReplyButtons: 3,
  callToActionButtons: 2,
  totalButtons: 10,
} as const;

export const TEMPLATE_LANGUAGES = [
  { code: "pt_BR", label: "Portugues (Brasil)" },
  { code: "pt_PT", label: "Portugues (Portugal)" },
  { code: "en_US", label: "Ingles (EUA)" },
  { code: "es_ES", label: "Espanhol (Espanha)" },
  { code: "es_MX", label: "Espanhol (Mexico)" },
] as const;

export const TEMPLATE_CATEGORY_LABELS: Record<string, string> = {
  MARKETING: "Marketing",
  UTILITY: "Utilidade",
  AUTHENTICATION: "Autenticacao",
};

export const TEMPLATE_STATUS_LABELS: Record<string, string> = {
  PENDING: "Em analise",
  APPROVED: "Aprovado",
  REJECTED: "Rejeitado",
  PAUSED: "Pausado",
  DISABLED: "Desativado",
  IN_APPEAL: "Em recurso",
  DELETED: "Excluido",
};

/**
 * Normaliza para o padrao exigido pela Meta:
 * sem acento, sem espaco, apenas minusculas, numeros e "_".
 * "Nome Teste" -> "nome_teste"
 */
export function normalizeTemplateName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 512);
}

export function isValidTemplateName(name: string): boolean {
  return /^[a-z0-9_]+$/.test(name) && name.length <= 512;
}

/** Indices das variaveis {{n}} presentes no texto, em ordem crescente. */
export function extractVariableIndexes(text: string): number[] {
  const found = new Set<number>();
  for (const match of text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) {
    found.add(Number(match[1]));
  }
  return [...found].sort((a, b) => a - b);
}

export function getBodyComponent(components: TemplateComponent[]) {
  return components.find((c) => c.type === "BODY");
}

/** Variaveis do corpo do template, com os exemplos declarados na criacao. */
export function getTemplateVariables(components: TemplateComponent[]): TemplateVariable[] {
  const body = getBodyComponent(components);
  if (!body || body.type !== "BODY") return [];
  const indexes = extractVariableIndexes(body.text);
  const samples = body.example?.body_text?.[0] ?? [];
  return indexes.map((index, position) => ({
    index,
    sample: samples[position] ?? "",
  }));
}

/**
 * A Meta exige que {{n}} seja sequencial a partir de 1, sem buracos.
 * Devolve a mensagem de erro ou null quando esta tudo certo.
 */
export function validateVariableSequence(text: string): string | null {
  const indexes = extractVariableIndexes(text);
  if (indexes.length === 0) return null;
  for (let i = 0; i < indexes.length; i += 1) {
    if (indexes[i] !== i + 1) {
      return `As variaveis devem ser sequenciais comecando em {{1}}. Encontrado {{${indexes[i]}}} onde era esperado {{${i + 1}}}.`;
    }
  }
  return null;
}

/** O corpo nao pode comecar nem terminar com variavel (regra da Meta). */
export function validateBodyEdges(text: string): string | null {
  const trimmed = text.trim();
  if (/^\{\{\s*\d+\s*\}\}/.test(trimmed)) {
    return "O corpo nao pode comecar com uma variavel.";
  }
  if (/\{\{\s*\d+\s*\}\}$/.test(trimmed)) {
    return "O corpo nao pode terminar com uma variavel.";
  }
  return null;
}

/**
 * Monta o array `components` do endpoint de envio, substituindo cada {{n}}
 * pelo valor resolvido para o destinatario.
 */
export function buildSendComponents(
  snapshot: TemplateSnapshot,
  variables: Record<string, string>,
): Array<Record<string, unknown>> {
  const body = getBodyComponent(snapshot.components);
  if (!body || body.type !== "BODY") return [];

  const indexes = extractVariableIndexes(body.text);
  if (indexes.length === 0) return [];

  return [
    {
      type: "body",
      parameters: indexes.map((index) => ({
        type: "text",
        text: variables[String(index)] ?? "",
      })),
    },
  ];
}

/** Preenche {{n}} com os exemplos, para o preview em tela. */
export function renderTemplateText(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, index: string) => values[index] || `{{${index}}}`);
}
