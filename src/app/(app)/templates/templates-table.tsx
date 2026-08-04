"use client";

import Link from "next/link";
import { useState } from "react";

import { Modal } from "@/components/modal";
import { TemplatePreview } from "@/components/template-preview";
import { Badge, Button, Card, Table, Td, Th, type BadgeTone } from "@/components/ui";
import {
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATE_STATUS_LABELS,
} from "@/lib/meta/templates";
import type { Template, TemplateStatus } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";
import { deleteTemplateAction } from "@/server/actions/templates";

const STATUS_TONE: Record<TemplateStatus, BadgeTone> = {
  APPROVED: "success",
  PENDING: "warning",
  IN_APPEAL: "warning",
  REJECTED: "danger",
  PAUSED: "warning",
  DISABLED: "neutral",
  DELETED: "neutral",
};

export function TemplatesTable({ templates }: { templates: Template[] }) {
  const [preview, setPreview] = useState<Template | null>(null);

  return (
    <>
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>Nome</Th>
              <Th>Categoria</Th>
              <Th>Idioma</Th>
              <Th>Status</Th>
              <Th>Atualizado</Th>
              <Th className="text-right">Acoes</Th>
            </tr>
          </thead>
          <tbody>
            {templates.map((template) => (
              <tr key={template.id} className="cursor-pointer hover:bg-canvas">
                <Td className="font-medium" >
                  <button type="button" className="text-left" onClick={() => setPreview(template)}>
                    {template.name}
                    {template.variables?.length ? (
                      <span className="ml-2 text-xs font-normal text-muted">
                        {template.variables.length} variavel(is)
                      </span>
                    ) : null}
                  </button>
                </Td>
                <Td>{TEMPLATE_CATEGORY_LABELS[template.category] ?? template.category}</Td>
                <Td className="text-muted">{template.language}</Td>
                <Td>
                  <Badge tone={STATUS_TONE[template.status] ?? "neutral"}>
                    {TEMPLATE_STATUS_LABELS[template.status] ?? template.status}
                  </Badge>
                </Td>
                <Td className="whitespace-nowrap text-muted">{formatDateTime(template.updated_at)}</Td>
                <Td className="text-right">
                  <div className="flex items-center justify-end gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setPreview(template)}>
                      Ver
                    </Button>
                    <Link href={`/templates/${template.id}`}>
                      <Button size="sm" variant="secondary">
                        Editar
                      </Button>
                    </Link>
                    <form
                      action={deleteTemplateAction}
                      onSubmit={(event) => {
                        if (!confirm(`Excluir o template "${template.name}"? Isso tambem remove na Meta.`)) {
                          event.preventDefault();
                        }
                      }}
                    >
                      <input type="hidden" name="templateId" value={template.id} />
                      <Button size="sm" variant="danger" type="submit">
                        Excluir
                      </Button>
                    </form>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={preview?.name ?? ""}
        footer={
          preview ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted">
                {TEMPLATE_CATEGORY_LABELS[preview.category] ?? preview.category} · {preview.language}
              </span>
              <Link href={`/templates/${preview.id}`}>
                <Button size="sm" variant="secondary">
                  Editar template
                </Button>
              </Link>
            </div>
          ) : null
        }
      >
        {preview ? (
          <div className="space-y-4">
            {preview.status === "REJECTED" && preview.rejected_reason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                Rejeitado pela Meta: {preview.rejected_reason}
              </div>
            ) : null}

            <TemplatePreview
              components={preview.components}
              values={Object.fromEntries(
                (preview.variables ?? []).map((variable) => [
                  String(variable.index),
                  variable.sample || `exemplo ${variable.index}`,
                ]),
              )}
            />

            {preview.variables?.length ? (
              <div>
                <h3 className="mb-2 text-sm font-medium text-ink">Variaveis</h3>
                <ul className="space-y-1 text-sm text-muted">
                  {preview.variables.map((variable) => (
                    <li key={variable.index}>
                      <code className="rounded bg-canvas px-1 py-0.5 text-xs">{`{{${variable.index}}}`}</code>{" "}
                      exemplo: {variable.sample || "—"}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
