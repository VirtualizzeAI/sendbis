/**
 * Verificacao rapida das libs puras: cifra, parser de planilha, normalizacao
 * de telefone e regras de template. Roda sem Supabase e sem rede.
 *
 *   npm run smoke
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import ExcelJS from "exceljs";

process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");

import { encrypt, decrypt, last4, verifyMetaSignature } from "@/lib/crypto";
import { csvFileName, toCsv } from "@/lib/csv";
import {
  buildRecipients,
  normalizePhone,
  parseSpreadsheet,
} from "@/lib/spreadsheet";
import {
  buildSendComponents,
  extractVariableIndexes,
  getTemplateVariables,
  isValidTemplateName,
  normalizeTemplateName,
  validateBodyEdges,
  validateVariableSequence,
} from "@/lib/meta/templates";
import { MetaApiError, MetaClient } from "@/lib/meta/client";
import type { TemplateComponent } from "@/lib/types";

const checks: string[] = [];
function ok(label: string) {
  checks.push(label);
  console.log(`  ok  ${label}`);
}

async function main() {
  // --- cifra -------------------------------------------------------------------
  {
    const secret = "EAAG_token_de_sistema_super_secreto";
    const sealed = encrypt(secret);
    assert.notEqual(sealed, secret);
    assert.equal(decrypt(sealed), secret);
    assert.equal(last4(secret), "reto");
    assert.notEqual(encrypt(secret), encrypt(secret), "IV deve ser aleatorio");
    assert.throws(() => decrypt("v1:aaa:bbb:ccc"));
    ok("AES-256-GCM cifra, decifra e rejeita payload adulterado");

    const body = JSON.stringify({ entry: [] });
    const appSecret = "app_secret";
    const sig = createHmac("sha256", appSecret).update(body).digest("hex");
    assert.equal(verifyMetaSignature(body, `sha256=${sig}`, appSecret), true);
    assert.equal(verifyMetaSignature(body, `sha256=${sig}`, "outro"), false);
    assert.equal(verifyMetaSignature(body, null, appSecret), false);
    ok("assinatura X-Hub-Signature-256 validada");
  }

  // --- telefones ---------------------------------------------------------------
  {
    const cases: Array<[string, string | null]> = [
      ["(11) 99999-9999", "+5511999999999"],
      ["11999999999", "+5511999999999"],
      ["5511999999999", "+5511999999999"],
      ["+55 11 99999 9999", "+5511999999999"],
      ["11 9999-9999", "+5511999999999"], // celular sem o nono digito
      ["5511 9999-9999", "+5511999999999"], // idem, com codigo do pais
      ["(11) 3333-4444", "+551133334444"], // fixo continua com 8 digitos
      ["", null],
      ["abc", null],
      ["123", null],
    ];
    for (const [input, expected] of cases) {
      const got = normalizePhone(input, "BR").e164;
      assert.equal(got, expected, `normalizePhone(${JSON.stringify(input)}) = ${got}`);
    }
    ok("normalizacao E.164 (incluindo o nono digito brasileiro)");
  }

  // --- planilhas ---------------------------------------------------------------
  {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Contatos");
    sheet.addRow(["Nome", "Telefone", "Desconto"]);
    sheet.addRow(["Joao", "(11) 98888-1111", "20%"]);
    sheet.addRow(["Maria", "11 98888-2222", "15%"]);
    sheet.addRow(["Ana", "11988883333", "10%"]);
    sheet.addRow(["Duplicada", "(11) 98888-1111", "5%"]);
    sheet.addRow(["Invalida", "telefone?", "5%"]);
    const xlsxBuffer = await workbook.xlsx.writeBuffer();

    const xlsxFile = new File([xlsxBuffer], "contatos.xlsx");
    const parsedXlsx = await parseSpreadsheet(xlsxFile);
    assert.deepEqual(parsedXlsx.headers, ["Nome", "Telefone", "Desconto"]);
    assert.equal(parsedXlsx.rows.length, 5);
    assert.equal(parsedXlsx.rows[0].Nome, "Joao");
    ok("leitura de .xlsx com cabecalho e linhas");

    const csv = "Nome,Telefone,Desconto\nJoao,(11) 98888-1111,20%\nMaria,11988882222,15%\n";
    const parsedCsv = await parseSpreadsheet(new File([csv], "contatos.csv"));
    assert.deepEqual(parsedCsv.headers, ["Nome", "Telefone", "Desconto"]);
    assert.equal(parsedCsv.rows.length, 2);
    ok("leitura de .csv");

    const built = buildRecipients(
      parsedXlsx.rows,
      {
        phone: "Telefone",
        variables: {
          "1": { type: "column", value: "Nome" },
          "2": { type: "static", value: "hoje" },
        },
      },
      "BR",
    );
    assert.equal(built.recipients.length, 3, "3 numeros validos e unicos");
    assert.equal(built.duplicateCount, 1);
    assert.equal(built.invalidCount, 1);
    assert.equal(built.recipients[0].phone_e164, "+5511988881111");
    assert.deepEqual(built.recipients[0].variables, { "1": "Joao", "2": "hoje" });
    ok("mapeamento de colunas, deduplicacao e descarte de invalidos");

    await assert.rejects(
      () => parseSpreadsheet(new File([Buffer.from("x")], "contatos.ods")),
      /nao e suportado/,
    );
    ok("formato nao suportado devolve erro explicativo");
  }

  // --- templates ---------------------------------------------------------------
  {
    assert.equal(normalizeTemplateName("Nome Teste"), "nome_teste");
    assert.equal(normalizeTemplateName("Promoção de Verão!"), "promocao_de_verao");
    assert.equal(normalizeTemplateName("  __A B__ "), "a_b");
    assert.equal(isValidTemplateName("nome_teste"), true);
    assert.equal(isValidTemplateName("Nome Teste"), false);
    ok("nome de template normalizado ao padrao da Meta");

    assert.deepEqual(extractVariableIndexes("Ola {{1}}, seu cupom {{2}} expira"), [1, 2]);
    assert.ok(validateVariableSequence("Ola {{1}} e {{3}}")?.includes("sequenciais"));
    assert.equal(validateVariableSequence("Ola {{1}} e {{2}}"), null);
    assert.ok(validateBodyEdges("{{1}} bem-vindo")?.includes("comecar"));
    assert.ok(validateBodyEdges("Ola, {{1}}")?.includes("terminar"));
    assert.equal(validateBodyEdges("Ola {{1}}, tudo bem?"), null);
    ok("regras de variaveis da Meta (sequencia e bordas do corpo)");

    const components: TemplateComponent[] = [
      {
        type: "BODY",
        text: "Ola {{1}}, seu desconto de {{2}} esta liberado.",
        example: { body_text: [["Joao", "20%"]] },
      },
      { type: "FOOTER", text: "Send Bis" },
    ];
    assert.deepEqual(getTemplateVariables(components), [
      { index: 1, sample: "Joao" },
      { index: 2, sample: "20%" },
    ]);

    const sendComponents = buildSendComponents(
      { name: "promo", language: "pt_BR", category: "MARKETING", components },
      { "1": "Maria", "2": "15%" },
    );
    assert.deepEqual(sendComponents, [
      {
        type: "body",
        parameters: [
          { type: "text", text: "Maria" },
          { type: "text", text: "15%" },
        ],
      },
    ]);
    ok("payload de envio montado com as variaveis do destinatario");
  }

  // --- cliente da Graph API ----------------------------------------------------
  {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const realFetch = globalThis.fetch;

    function mockFetch(status: number, body: unknown) {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(JSON.stringify(body), { status });
      }) as typeof fetch;
    }

    try {
      mockFetch(200, { messages: [{ id: "wamid.ABC123" }] });
      const client = new MetaClient({ accessToken: "TOKEN", graphVersion: "v22.0" });

      const wamid = await client.sendTemplateMessage({
        phoneNumberId: "PN1",
        to: "5511999999999",
        templateName: "promo",
        language: "pt_BR",
        components: [{ type: "body", parameters: [{ type: "text", text: "Maria" }] }],
      });

      assert.equal(wamid, "wamid.ABC123");
      assert.equal(calls[0].url, "https://graph.facebook.com/v22.0/PN1/messages");
      assert.equal(calls[0].init.method, "POST");
      assert.match(String((calls[0].init.headers as Record<string, string>).Authorization), /^Bearer TOKEN$/);

      const sentBody = JSON.parse(String(calls[0].init.body));
      assert.equal(sentBody.messaging_product, "whatsapp");
      assert.equal(sentBody.to, "5511999999999");
      assert.equal(sentBody.template.name, "promo");
      assert.equal(sentBody.template.language.code, "pt_BR");
      assert.equal(sentBody.template.components[0].parameters[0].text, "Maria");
      ok("envio de template monta a requisicao correta para a Graph API");

      // Erro transitorio (throughput) deve ser retentavel.
      mockFetch(400, { error: { message: "rate limit", code: 80007 } });
      await assert.rejects(
        () => client.sendTemplateMessage({ phoneNumberId: "PN1", to: "5511", templateName: "t", language: "pt_BR" }),
        (error: unknown) => {
          assert.ok(error instanceof MetaApiError);
          assert.equal(error.retryable, true);
          assert.equal(error.isAuthError, false);
          return true;
        },
      );

      // Token invalido: nao adianta retentar.
      mockFetch(401, { error: { message: "token expirado", code: 190 } });
      await assert.rejects(
        () => client.getBusiness("123"),
        (error: unknown) => {
          assert.ok(error instanceof MetaApiError);
          assert.equal(error.isAuthError, true);
          return true;
        },
      );

      // Numero fora do WhatsApp: falha definitiva.
      mockFetch(400, { error: { message: "nao e whatsapp", code: 131026 } });
      await assert.rejects(
        () => client.sendTemplateMessage({ phoneNumberId: "PN1", to: "5511", templateName: "t", language: "pt_BR" }),
        (error: unknown) => {
          assert.ok(error instanceof MetaApiError);
          assert.equal(error.retryable, false);
          return true;
        },
      );
      ok("erros da Meta classificados entre retentar e falha definitiva");
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  // --- exportacao CSV -----------------------------------------------------------
  {
    const csv = toCsv(
      ["Telefone", "Motivo", "Variavel 1"],
      [
        ["+5511999999999", "Numero nao esta no WhatsApp", "Joao"],
        ["+5511988887777", 'Erro com "aspas", virgula e\nquebra', "Maria"],
        ["=CMD()", "-2+3", "@SUM(A1)"],
      ],
    );

    assert.ok(csv.startsWith("﻿"), "precisa do BOM para o Excel nao quebrar acentos");

    const lines = csv.slice(1).split("\r\n");
    assert.equal(lines[0], "Telefone,Motivo,Variavel 1");

    // Telefone em E.164 comeca com "+": sem o apostrofo o Excel trata como formula.
    assert.equal(lines[1], "'+5511999999999,Numero nao esta no WhatsApp,Joao");

    // Aspas duplicadas, e o campo inteiro entre aspas por conter , e quebra de linha.
    assert.ok(lines[2].includes('"Erro com ""aspas"", virgula e'));

    // Todos os gatilhos de formula neutralizados.
    assert.ok(csv.includes("'=CMD()"));
    assert.ok(csv.includes("'-2+3"));
    assert.ok(csv.includes("'@SUM(A1)"));

    // Reimportar o CSV exportado tem que devolver o mesmo telefone.
    assert.equal(normalizePhone("'+5511999999999", "BR").e164, "+5511999999999");

    assert.equal(csvFileName("Campanha de Verão", "Não enviados"), "campanha-de-verao-nao-enviados.csv");
    assert.equal(csvFileName("   "), "export.csv");
    ok("CSV com BOM, escape e protecao contra injecao de formula");
  }

  console.log(`\n${checks.length} verificacoes passaram.`);

}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
