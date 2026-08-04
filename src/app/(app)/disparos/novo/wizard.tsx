"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";

import { TemplatePreview } from "@/components/template-preview";
import { Alert, Button, Card, Field, Input, Select } from "@/components/ui";
import { ACCEPTED_SPREADSHEET_TYPES } from "@/lib/spreadsheet";
import type { TemplateComponent, TemplateVariable, VariableSource } from "@/lib/types";
import { cn, formatNumber } from "@/lib/utils";
import {
  createBroadcastAction,
  previewSpreadsheetAction,
  type SheetPreview,
} from "@/server/actions/broadcasts";

interface TemplateOption {
  id: string;
  name: string;
  language: string;
  category: string;
  components: TemplateComponent[];
  variables: TemplateVariable[];
}

const STEPS = ["Dados do disparo", "Planilha de contatos", "Mapeamento e revisao"];

export function NewBroadcastWizard({
  templates,
  channels,
}: {
  templates: TemplateOption[];
  channels: { id: string; label: string }[];
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "");

  const [sheet, setSheet] = useState<SheetPreview | null>(null);
  const [phoneColumn, setPhoneColumn] = useState("");
  const [variableSources, setVariableSources] = useState<Record<string, VariableSource>>({});

  const [error, setError] = useState<string | null>(null);
  const [uploading, startUpload] = useTransition();
  const [creating, startCreate] = useTransition();

  const template = useMemo(
    () => templates.find((item) => item.id === templateId),
    [templates, templateId],
  );

  /** Palpite da coluna de telefone pelo nome do cabecalho. */
  function guessPhoneColumn(headers: string[]): string {
    const candidates = ["telefone", "celular", "whatsapp", "phone", "numero", "número", "fone", "contato"];
    const match = headers.find((header) =>
      candidates.some((candidate) => header.toLowerCase().includes(candidate)),
    );
    return match ?? headers[0] ?? "";
  }

  function handleUpload(file: File) {
    setError(null);
    const formData = new FormData();
    formData.append("file", file);

    startUpload(async () => {
      const result = await previewSpreadsheetAction(formData);
      if (result.error) {
        setError(result.error);
        setSheet(null);
        return;
      }
      setSheet(result);

      const headers = result.headers ?? [];
      const guessed = guessPhoneColumn(headers);
      setPhoneColumn(guessed);

      // Pre-mapeia variaveis quando o nome da coluna e obvio.
      const remaining = headers.filter((header) => header !== guessed);
      const preset: Record<string, VariableSource> = {};
      (template?.variables ?? []).forEach((variable, index) => {
        const column = remaining[index];
        preset[String(variable.index)] = column
          ? { type: "column", value: column }
          : { type: "static", value: "" };
      });
      setVariableSources(preset);
      setStep(2);
    });
  }

  function handleCreate(startNow: boolean) {
    if (!sheet?.rows?.length) return;
    setError(null);

    startCreate(async () => {
      const result = await createBroadcastAction({
        name,
        templateId,
        channelId,
        fileName: sheet.fileName,
        mapping: { phone: phoneColumn, variables: variableSources },
        rows: sheet.rows!,
        startNow,
      });

      if (result.error) {
        setError(result.error);
        return;
      }
      router.push(`/disparos/${result.broadcastId}`);
    });
  }

  const previewValues = useMemo(() => {
    const firstRow = sheet?.sampleRows?.[0];
    const values: Record<string, string> = {};
    for (const variable of template?.variables ?? []) {
      const source = variableSources[String(variable.index)];
      if (!source) continue;
      values[String(variable.index)] =
        source.type === "static"
          ? source.value || `{{${variable.index}}}`
          : (firstRow?.[source.value] ?? `{{${variable.index}}}`);
    }
    return values;
  }, [template, variableSources, sheet]);

  const canAdvanceStep0 = name.trim().length >= 2 && templateId && channelId;
  const unmappedVariable = (template?.variables ?? []).find((variable) => {
    const source = variableSources[String(variable.index)];
    return !source || !source.value.trim();
  });

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((label, index) => (
          <li
            key={label}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
              index === step
                ? "border-brand-300 bg-brand-50 text-brand-800"
                : index < step
                  ? "border-line bg-white text-muted"
                  : "border-dashed border-line bg-white text-muted",
            )}
          >
            <span
              className={cn(
                "grid size-5 place-items-center rounded-full text-xs font-semibold",
                index <= step ? "bg-brand-600 text-white" : "bg-line text-muted",
              )}
            >
              {index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      {error ? <Alert>{error}</Alert> : null}

      {step === 0 ? (
        <Card className="space-y-4 p-5">
          <Field label="Nome do disparo" htmlFor="broadcastName" hint="Serve para identificar a campanha na listagem.">
            <Input
              id="broadcastName"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Black Friday - base ativa"
              required
            />
          </Field>

          <Field label="Template" htmlFor="templateId" hint="Somente templates aprovados pela Meta aparecem aqui.">
            <Select id="templateId" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
              {templates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.language})
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Canal de envio" htmlFor="channelId" hint="Numero conectado a sua Business Manager.">
            <Select id="channelId" value={channelId} onChange={(event) => setChannelId(event.target.value)}>
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.label}
                </option>
              ))}
            </Select>
          </Field>

          {template ? (
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Previa do template</p>
              <TemplatePreview
                components={template.components}
                values={Object.fromEntries(
                  template.variables.map((variable) => [
                    String(variable.index),
                    variable.sample || `{{${variable.index}}}`,
                  ]),
                )}
              />
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button disabled={!canAdvanceStep0} onClick={() => setStep(1)}>
              Continuar
            </Button>
          </div>
        </Card>
      ) : null}

      {step === 1 ? (
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-base font-semibold text-ink">Planilha de contatos</h2>
            <p className="mt-1 text-sm text-muted">
              Aceitamos {ACCEPTED_SPREADSHEET_TYPES}. A primeira linha precisa ser o cabecalho das
              colunas.
            </p>
          </div>

          <label
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-canvas px-6 py-12 text-center transition-colors hover:border-brand-300 hover:bg-brand-50/40"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const file = event.dataTransfer.files?.[0];
              if (file) handleUpload(file);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="sr-only"
              accept={ACCEPTED_SPREADSHEET_TYPES}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) handleUpload(file);
              }}
            />
            <span className="text-sm font-medium text-ink">
              {uploading ? "Lendo a planilha..." : "Clique para escolher ou arraste o arquivo aqui"}
            </span>
            <span className="text-xs text-muted">Ate 100.000 linhas por disparo</span>
          </label>

          <div className="flex justify-between">
            <Button variant="secondary" onClick={() => setStep(0)}>
              Voltar
            </Button>
          </div>
        </Card>
      ) : null}

      {step === 2 && sheet?.headers ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <Card className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-ink">Mapeamento das colunas</h2>
                  <p className="text-sm text-muted">
                    {sheet.fileName} · {formatNumber(sheet.totalRows ?? 0)} linha(s)
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setStep(1)}>
                  Trocar planilha
                </Button>
              </div>

              <Field
                label="Coluna com os telefones"
                htmlFor="phoneColumn"
                hint="Os numeros sao convertidos para o formato internacional automaticamente."
              >
                <Select
                  id="phoneColumn"
                  value={phoneColumn}
                  onChange={(event) => setPhoneColumn(event.target.value)}
                >
                  {sheet.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </Select>
              </Field>

              {(template?.variables ?? []).length > 0 ? (
                <div className="space-y-3">
                  <p className="text-sm font-medium text-ink">Variaveis do template</p>
                  {(template?.variables ?? []).map((variable) => {
                    const key = String(variable.index);
                    const source = variableSources[key] ?? { type: "column" as const, value: "" };
                    return (
                      <div key={key} className="grid gap-2 sm:grid-cols-[80px_140px_1fr] sm:items-center">
                        <code className="rounded bg-canvas px-2 py-1.5 text-center text-xs">
                          {`{{${variable.index}}}`}
                        </code>
                        <Select
                          value={source.type}
                          onChange={(event) =>
                            setVariableSources((current) => ({
                              ...current,
                              [key]: { type: event.target.value as VariableSource["type"], value: "" },
                            }))
                          }
                          aria-label={`Origem da variavel ${variable.index}`}
                        >
                          <option value="column">Coluna</option>
                          <option value="static">Valor fixo</option>
                        </Select>
                        {source.type === "column" ? (
                          <Select
                            value={source.value}
                            onChange={(event) =>
                              setVariableSources((current) => ({
                                ...current,
                                [key]: { type: "column", value: event.target.value },
                              }))
                            }
                            aria-label={`Coluna da variavel ${variable.index}`}
                          >
                            <option value="">Selecione a coluna…</option>
                            {sheet.headers!.map((header) => (
                              <option key={header} value={header}>
                                {header}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <Input
                            value={source.value}
                            onChange={(event) =>
                              setVariableSources((current) => ({
                                ...current,
                                [key]: { type: "static", value: event.target.value },
                              }))
                            }
                            placeholder={variable.sample || "Valor enviado para todos"}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-muted">Este template nao tem variaveis para mapear.</p>
              )}
            </Card>

            <Card>
              <div className="border-b border-line px-4 py-3">
                <h2 className="text-base font-semibold text-ink">Previa da planilha</h2>
                <p className="text-xs text-muted">Primeiras {sheet.sampleRows?.length ?? 0} linhas.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      {sheet.headers.map((header) => (
                        <th
                          key={header}
                          className={cn(
                            "whitespace-nowrap border-b border-line px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide",
                            header === phoneColumn ? "bg-brand-50 text-brand-800" : "text-muted",
                          )}
                        >
                          {header}
                          {header === phoneColumn ? " (telefone)" : ""}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(sheet.sampleRows ?? []).map((row, index) => (
                      <tr key={index}>
                        {sheet.headers!.map((header) => (
                          <td
                            key={header}
                            className={cn(
                              "whitespace-nowrap border-b border-line px-3 py-2",
                              header === phoneColumn ? "bg-brand-50/50 font-medium" : "text-ink",
                            )}
                          >
                            {row[header]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-ink">Como a mensagem vai sair</h2>
              {template ? (
                <TemplatePreview components={template.components} values={previewValues} />
              ) : null}
              <p className="mt-3 text-xs text-muted">
                Valores da primeira linha da planilha.
              </p>
            </Card>

            <Card className="space-y-3 p-4">
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted">Linhas na planilha</dt>
                  <dd className="font-medium text-ink">{formatNumber(sheet.totalRows ?? 0)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Template</dt>
                  <dd className="font-medium text-ink">{template?.name}</dd>
                </div>
              </dl>

              {unmappedVariable ? (
                <Alert tone="info">
                  Defina a origem da variavel {`{{${unmappedVariable.index}}}`} antes de disparar.
                </Alert>
              ) : null}

              <Button
                className="w-full"
                disabled={creating || !phoneColumn || Boolean(unmappedVariable)}
                onClick={() => handleCreate(true)}
              >
                {creating ? "Criando disparo..." : "Criar e iniciar disparo"}
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                disabled={creating || !phoneColumn || Boolean(unmappedVariable)}
                onClick={() => handleCreate(false)}
              >
                Salvar como rascunho
              </Button>
              <p className="text-xs text-muted">
                Telefones invalidos e repetidos sao descartados na criacao — o resumo aparece na
                proxima tela.
              </p>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
