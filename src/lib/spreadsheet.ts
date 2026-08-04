import Papa from "papaparse";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

import { serverEnv } from "@/lib/env";

export interface ParsedSheet {
  headers: string[];
  /** Todas as linhas, ja como objeto coluna -> valor em texto. */
  rows: Record<string, string>[];
}

const EXCEL_EXTENSIONS = [".xlsx", ".xlsm", ".xltx"];
const TEXT_EXTENSIONS = [".csv", ".tsv", ".txt"];

export const ACCEPTED_SPREADSHEET_TYPES = [...EXCEL_EXTENSIONS, ...TEXT_EXTENSIONS].join(",");

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  return index === -1 ? "" : fileName.slice(index).toLowerCase();
}

/** Cabecalhos vazios viram "Coluna 1", "Coluna 2"... e duplicados ganham sufixo. */
function normalizeHeaders(raw: (string | undefined)[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((value, index) => {
    const base = (value ?? "").toString().trim() || `Coluna ${index + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const rich = value as { text?: string; result?: unknown; richText?: { text: string }[] };
    if (typeof rich.text === "string") return rich.text.trim();
    if (Array.isArray(rich.richText)) return rich.richText.map((part) => part.text).join("").trim();
    if (rich.result !== undefined) return cellToString(rich.result);
    return "";
  }
  return String(value).trim();
}

async function parseExcel(buffer: Buffer): Promise<ParsedSheet> {
  // Import dinamico: exceljs e pesado e so e necessario nesta rota.
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("A planilha nao tem nenhuma aba com dados.");

  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as unknown[];
    // exceljs devolve o indice 0 vazio.
    matrix.push(values.slice(1).map(cellToString));
  });

  if (matrix.length === 0) throw new Error("A planilha esta vazia.");

  const headers = normalizeHeaders(matrix[0]);
  const rows = matrix.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = cells[index] ?? "";
    });
    return record;
  });

  return { headers, rows: rows.filter((row) => Object.values(row).some((v) => v !== "")) };
}

function parseDelimited(content: string): ParsedSheet {
  const result = Papa.parse<string[]>(content, {
    skipEmptyLines: "greedy",
  });

  const matrix = (result.data ?? []).filter((row) => Array.isArray(row));
  if (matrix.length === 0) throw new Error("O arquivo esta vazio.");

  const headers = normalizeHeaders(matrix[0]);
  const rows = matrix.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (cells[index] ?? "").toString().trim();
    });
    return record;
  });

  return { headers, rows: rows.filter((row) => Object.values(row).some((v) => v !== "")) };
}

/** Le a planilha enviada no upload. Aceita Excel e arquivos delimitados. */
export async function parseSpreadsheet(file: File): Promise<ParsedSheet> {
  const extension = extensionOf(file.name);
  const buffer = Buffer.from(await file.arrayBuffer());

  if (EXCEL_EXTENSIONS.includes(extension)) {
    return parseExcel(buffer);
  }
  if (TEXT_EXTENSIONS.includes(extension) || extension === "") {
    return parseDelimited(buffer.toString("utf8"));
  }
  if (extension === ".xls" || extension === ".ods") {
    throw new Error(
      `Formato ${extension} nao e suportado diretamente. Abra o arquivo e salve como .xlsx ou .csv.`,
    );
  }
  throw new Error(`Formato ${extension} nao suportado. Use ${ACCEPTED_SPREADSHEET_TYPES}.`);
}

export interface NormalizedPhone {
  e164: string | null;
  reason?: "vazio" | "invalido";
}

/**
 * Celular brasileiro exportado de CRM antigo costuma vir sem o nono digito
 * ("11 9999-8888"). A forma de 10 digitos ainda passa como valida, entao a
 * correcao precisa vir antes da validacao, nao como fallback.
 * Devolve null quando nao ha nada a corrigir.
 */
function applyBrazilNinthDigit(cleaned: string): string | null {
  const digits = cleaned.replace(/\D/g, "");
  // Só tratamos "55" como codigo do pais quando o tamanho total combina;
  // "5511999999" tambem poderia ser o DDD 55 do Rio Grande do Sul.
  const national =
    (digits.length === 12 || digits.length === 13) && digits.startsWith("55")
      ? digits.slice(2)
      : digits;

  // DDD + 8 digitos comecando em 6-9 = celular sem o nono digito.
  if (national.length === 10 && /^[1-9][0-9][6-9]/.test(national)) {
    return `+55${national.slice(0, 2)}9${national.slice(2)}`;
  }
  return null;
}

/**
 * Converte o telefone da planilha para E.164.
 * Aceita "(11) 99999-9999", "11999999999", "5511999999999" e "+55 11 9...".
 */
export function normalizePhone(raw: string, country = serverEnv.defaultCountry): NormalizedPhone {
  const trimmed = (raw ?? "").toString().trim();
  if (!trimmed) return { e164: null, reason: "vazio" };

  const withoutNoise = trimmed.replace(/[^\d+]/g, "");
  // "+" so faz sentido no inicio.
  const cleaned = withoutNoise.startsWith("+")
    ? `+${withoutNoise.slice(1).replace(/\+/g, "")}`
    : withoutNoise.replace(/\+/g, "");
  if (!cleaned.replace(/\D/g, "")) return { e164: null, reason: "invalido" };

  const candidates: string[] = [];
  if (country === "BR") {
    const fixed = applyBrazilNinthDigit(cleaned);
    if (fixed) candidates.push(fixed);
  }
  candidates.push(cleaned);
  if (!cleaned.startsWith("+")) candidates.push(`+${cleaned}`);

  for (const candidate of candidates) {
    const parsed = parsePhoneNumberFromString(candidate, country as CountryCode);
    if (parsed?.isValid()) return { e164: parsed.number };
  }

  return { e164: null, reason: "invalido" };
}

export interface RecipientDraft {
  phone_e164: string;
  raw_phone: string;
  variables: Record<string, string>;
}

export interface BuildRecipientsResult {
  recipients: RecipientDraft[];
  invalidCount: number;
  duplicateCount: number;
  /** Amostra dos primeiros problemas, para mostrar na revisao. */
  invalidSamples: string[];
}

/**
 * Aplica o mapeamento de colunas as linhas da planilha e devolve os
 * destinatarios prontos, ja sem invalidos e sem numeros repetidos.
 */
export function buildRecipients(
  rows: Record<string, string>[],
  mapping: { phone: string; variables: Record<string, { type: "column" | "static"; value: string }> },
  country?: string,
): BuildRecipientsResult {
  const recipients: RecipientDraft[] = [];
  const seen = new Set<string>();
  const invalidSamples: string[] = [];
  let invalidCount = 0;
  let duplicateCount = 0;

  for (const row of rows) {
    const raw = row[mapping.phone] ?? "";
    const { e164 } = normalizePhone(raw, country);

    if (!e164) {
      invalidCount += 1;
      if (raw.trim() && invalidSamples.length < 10) invalidSamples.push(raw.trim());
      continue;
    }
    if (seen.has(e164)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(e164);

    const variables: Record<string, string> = {};
    for (const [index, source] of Object.entries(mapping.variables)) {
      variables[index] = source.type === "static" ? source.value : (row[source.value] ?? "");
    }

    recipients.push({ phone_e164: e164, raw_phone: raw.trim(), variables });
  }

  return { recipients, invalidCount, duplicateCount, invalidSamples };
}
