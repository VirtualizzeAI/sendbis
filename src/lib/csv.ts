/**
 * Geracao de CSV para exportar destinatarios de um disparo.
 *
 * Dois cuidados que sao facil de errar:
 *
 * 1. BOM UTF-8, senao o Excel abre os acentos quebrados.
 * 2. Injecao de formula: telefone em E.164 comeca com "+", e o Excel trataria
 *    "+5511999999999" como formula. Celulas que comecam com =, +, -, @, tab ou
 *    CR recebem um apostrofo na frente, que o Excel consome ao exibir.
 */

const BOM = "﻿";
const FORMULA_TRIGGERS = ["=", "+", "-", "@", "\t", "\r"];

function escapeCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = FORMULA_TRIGGERS.includes(text[0]) ? `'${text}` : text;

  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCell).join(","));
  return BOM + lines.join("\r\n") + "\r\n";
}

/** Nome de arquivo seguro, sem acento nem caractere que atrapalhe o download. */
export function csvFileName(...parts: string[]): string {
  const slug = parts
    .join("-")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "export"}.csv`;
}
