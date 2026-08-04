"use client";

import { useActionState, useMemo, useState } from "react";

import { SubmitButton } from "@/components/submit-button";
import { TemplatePreview } from "@/components/template-preview";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import {
  TEMPLATE_LANGUAGES,
  TEMPLATE_LIMITS,
  extractVariableIndexes,
  normalizeTemplateName,
  validateBodyEdges,
  validateVariableSequence,
} from "@/lib/meta/templates";
import type { TemplateButton, TemplateCategory, TemplateComponent } from "@/lib/types";
import {
  createTemplateAction,
  updateTemplateAction,
  type ActionState,
} from "@/server/actions/templates";

interface AccountOption {
  id: string;
  name: string;
}

export interface TemplateFormInitial {
  templateId?: string;
  whatsappAccountId: string;
  name: string;
  language: string;
  category: TemplateCategory;
  header: string;
  body: string;
  footer: string;
  samples: string[];
  buttons: TemplateButton[];
}

type ButtonDraft = { type: TemplateButton["type"]; text: string; value: string };

const EMPTY_BUTTON: ButtonDraft = { type: "QUICK_REPLY", text: "", value: "" };

export function TemplateForm({
  accounts,
  initial,
  mode,
}: {
  accounts: AccountOption[];
  initial: TemplateFormInitial;
  mode: "create" | "edit";
}) {
  const action = mode === "create" ? createTemplateAction : updateTemplateAction;
  const [state, formAction] = useActionState<ActionState, FormData>(action, {});

  const [name, setName] = useState(initial.name);
  const [header, setHeader] = useState(initial.header);
  const [body, setBody] = useState(initial.body);
  const [footer, setFooter] = useState(initial.footer);
  const [samples, setSamples] = useState<string[]>(initial.samples);
  const [buttons, setButtons] = useState<ButtonDraft[]>(
    initial.buttons.map((button) => ({
      type: button.type,
      text: button.text,
      value: button.type === "URL" ? button.url : button.type === "PHONE_NUMBER" ? button.phone_number : "",
    })),
  );

  const variableIndexes = useMemo(() => extractVariableIndexes(body), [body]);
  const bodyWarning = useMemo(
    () => validateVariableSequence(body) ?? validateBodyEdges(body),
    [body],
  );

  const previewComponents = useMemo<TemplateComponent[]>(() => {
    const components: TemplateComponent[] = [];
    if (header.trim()) components.push({ type: "HEADER", format: "TEXT", text: header });
    components.push({ type: "BODY", text: body });
    if (footer.trim()) components.push({ type: "FOOTER", text: footer });
    const validButtons = buttons.filter((button) => button.text.trim());
    if (validButtons.length) {
      components.push({
        type: "BUTTONS",
        buttons: validButtons.map((button) =>
          button.type === "URL"
            ? { type: "URL", text: button.text, url: button.value }
            : button.type === "PHONE_NUMBER"
              ? { type: "PHONE_NUMBER", text: button.text, phone_number: button.value }
              : { type: "QUICK_REPLY", text: button.text },
        ),
      });
    }
    return components;
  }, [header, body, footer, buttons]);

  const previewValues = useMemo(
    () =>
      Object.fromEntries(
        variableIndexes.map((index, position) => [
          String(index),
          samples[position]?.trim() || `exemplo ${index}`,
        ]),
      ),
    [variableIndexes, samples],
  );

  const hasQuickReply = buttons.some((b) => b.type === "QUICK_REPLY" && b.text.trim());
  const hasCallToAction = buttons.some((b) => b.type !== "QUICK_REPLY" && b.text.trim());

  function addButton() {
    if (buttons.length >= TEMPLATE_LIMITS.totalButtons) return;
    setButtons((current) => [...current, { ...EMPTY_BUTTON }]);
  }

  function updateButton(index: number, patch: Partial<ButtonDraft>) {
    setButtons((current) => current.map((button, i) => (i === index ? { ...button, ...patch } : button)));
  }

  return (
    <form action={formAction} className="grid gap-6 lg:grid-cols-[1fr_360px]">
      {initial.templateId ? <input type="hidden" name="templateId" value={initial.templateId} /> : null}

      <div className="space-y-4">
        {state.error ? <Alert>{state.error}</Alert> : null}
        {state.success ? <Alert tone="success">{state.success}</Alert> : null}

        <Card className="space-y-4 p-5">
          <h2 className="text-base font-semibold text-ink">Identificacao</h2>

          <Field
            label="Conta WhatsApp"
            htmlFor="whatsappAccountId"
            hint="O template fica vinculado a esta WABA."
          >
            <Select
              id="whatsappAccountId"
              name="whatsappAccountId"
              defaultValue={initial.whatsappAccountId}
              required
              disabled={mode === "edit"}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
            {mode === "edit" ? (
              <input type="hidden" name="whatsappAccountId" value={initial.whatsappAccountId} />
            ) : null}
          </Field>

          <Field
            label="Nome do template"
            htmlFor="name"
            hint="Padrao da Meta: minusculas, numeros e underline. Ex.: nome_teste"
          >
            <Input
              id="name"
              name="name"
              value={name}
              onChange={(event) => setName(normalizeTemplateName(event.target.value))}
              onBlur={(event) => setName(normalizeTemplateName(event.target.value))}
              placeholder="nome_teste"
              required
              readOnly={mode === "edit"}
              disabled={mode === "edit"}
            />
            {mode === "edit" ? <input type="hidden" name="name" value={name} /> : null}
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Categoria" htmlFor="category">
              <Select id="category" name="category" defaultValue={initial.category} required>
                <option value="MARKETING">Marketing</option>
                <option value="UTILITY">Utilidade</option>
                <option value="AUTHENTICATION">Autenticacao</option>
              </Select>
            </Field>

            <Field label="Idioma" htmlFor="language">
              <Select
                id="language"
                name="language"
                defaultValue={initial.language}
                required
                disabled={mode === "edit"}
              >
                {TEMPLATE_LANGUAGES.map((language) => (
                  <option key={language.code} value={language.code}>
                    {language.label}
                  </option>
                ))}
              </Select>
              {mode === "edit" ? <input type="hidden" name="language" value={initial.language} /> : null}
            </Field>
          </div>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="text-base font-semibold text-ink">Conteudo</h2>

          <Field
            label="Cabecalho (opcional)"
            htmlFor="header"
            hint={`Texto fixo, ate ${TEMPLATE_LIMITS.headerText} caracteres. Midia sera suportada em uma proxima versao.`}
          >
            <Input
              id="header"
              name="header"
              value={header}
              maxLength={TEMPLATE_LIMITS.headerText}
              onChange={(event) => setHeader(event.target.value)}
              placeholder="Oferta especial"
            />
          </Field>

          <Field
            label="Corpo da mensagem"
            htmlFor="body"
            error={bodyWarning}
            hint={`Use {{1}}, {{2}}... para variaveis. ${body.length}/${TEMPLATE_LIMITS.bodyText} caracteres.`}
          >
            <Textarea
              id="body"
              name="body"
              value={body}
              maxLength={TEMPLATE_LIMITS.bodyText}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Ola {{1}}, seu cupom de {{2}} esta disponivel ate amanha."
              required
            />
          </Field>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setBody((current) => `${current}{{${variableIndexes.length + 1}}}`)}
            >
              + Inserir variavel {`{{${variableIndexes.length + 1}}}`}
            </Button>
          </div>

          {variableIndexes.length > 0 ? (
            <div className="rounded-lg border border-line bg-canvas p-3">
              <p className="mb-2 text-sm font-medium text-ink">Exemplos das variaveis</p>
              <p className="mb-3 text-xs text-muted">
                A Meta exige um valor de exemplo para cada variavel na hora da analise.
              </p>
              <div className="space-y-2">
                {variableIndexes.map((index, position) => (
                  <div key={index} className="flex items-center gap-2">
                    <code className="w-14 shrink-0 rounded bg-white px-1.5 py-1 text-center text-xs">
                      {`{{${index}}}`}
                    </code>
                    <Input
                      name="sample"
                      value={samples[position] ?? ""}
                      onChange={(event) =>
                        setSamples((current) => {
                          const next = [...current];
                          next[position] = event.target.value;
                          return next;
                        })
                      }
                      placeholder={`Exemplo para {{${index}}}`}
                      required
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <Field
            label="Rodape (opcional)"
            htmlFor="footer"
            hint={`Ate ${TEMPLATE_LIMITS.footerText} caracteres, sem variaveis.`}
          >
            <Input
              id="footer"
              name="footer"
              value={footer}
              maxLength={TEMPLATE_LIMITS.footerText}
              onChange={(event) => setFooter(event.target.value)}
              placeholder="Responda SAIR para nao receber mais"
            />
          </Field>
        </Card>

        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">Botoes (opcional)</h2>
            <Button type="button" size="sm" variant="secondary" onClick={addButton}>
              Adicionar botao
            </Button>
          </div>

          {hasQuickReply && hasCallToAction ? (
            <Alert>
              A Meta nao aceita misturar respostas rapidas com botoes de URL/telefone no mesmo
              template.
            </Alert>
          ) : null}

          {buttons.length === 0 ? (
            <p className="text-sm text-muted">
              Ate {TEMPLATE_LIMITS.quickReplyButtons} respostas rapidas ou{" "}
              {TEMPLATE_LIMITS.callToActionButtons} botoes de acao (URL/telefone).
            </p>
          ) : (
            <div className="space-y-3">
              {buttons.map((button, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[150px_1fr_auto]">
                  <Select
                    name="buttonType"
                    value={button.type}
                    onChange={(event) =>
                      updateButton(index, { type: event.target.value as TemplateButton["type"] })
                    }
                  >
                    <option value="QUICK_REPLY">Resposta rapida</option>
                    <option value="URL">Abrir site</option>
                    <option value="PHONE_NUMBER">Ligar</option>
                  </Select>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      name="buttonText"
                      value={button.text}
                      maxLength={TEMPLATE_LIMITS.buttonText}
                      onChange={(event) => updateButton(index, { text: event.target.value })}
                      placeholder="Texto do botao"
                    />
                    {button.type === "QUICK_REPLY" ? (
                      <input type="hidden" name="buttonValue" value="" />
                    ) : (
                      <Input
                        name="buttonValue"
                        value={button.value}
                        onChange={(event) => updateButton(index, { value: event.target.value })}
                        placeholder={button.type === "URL" ? "https://exemplo.com" : "+5511999999999"}
                      />
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setButtons((current) => current.filter((_, i) => i !== index))}
                    aria-label="Remover botao"
                  >
                    Remover
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="flex gap-2">
          <SubmitButton
            pendingLabel={mode === "create" ? "Enviando para a Meta..." : "Atualizando..."}
            disabled={Boolean(bodyWarning) || (hasQuickReply && hasCallToAction)}
          >
            {mode === "create" ? "Criar e enviar para analise" : "Salvar alteracoes"}
          </SubmitButton>
        </div>
      </div>

      <div className="lg:sticky lg:top-8 lg:self-start">
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold text-ink">Preview</h2>
          <TemplatePreview components={previewComponents} values={previewValues} />
          <p className="mt-3 text-xs text-muted">
            Depois de criado, o template passa por analise da Meta. Ele so pode ser usado em
            disparos quando o status ficar Aprovado.
          </p>
        </Card>
      </div>
    </form>
  );
}
