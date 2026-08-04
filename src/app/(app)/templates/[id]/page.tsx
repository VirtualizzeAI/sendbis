import Link from "next/link";
import { notFound } from "next/navigation";

import { Alert, PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { TemplateButton, TemplateComponent } from "@/lib/types";

import { TemplateForm } from "../template-form";

export const metadata = { title: "Editar template · Send Bis" };

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const supabase = await createClient();

  const { data: template } = await supabase
    .from("templates")
    .select("id, whatsapp_account_id, name, language, category, status, components, rejected_reason")
    .eq("id", id)
    .eq("organization_id", session.organization.id)
    .maybeSingle();

  if (!template) notFound();

  const { data: accounts } = await supabase
    .from("whatsapp_accounts")
    .select("id, name, waba_id")
    .eq("organization_id", session.organization.id)
    .order("name");

  const components = (template.components ?? []) as TemplateComponent[];
  const header = components.find((c) => c.type === "HEADER");
  const body = components.find((c) => c.type === "BODY");
  const footer = components.find((c) => c.type === "FOOTER");
  const buttons = components.find((c) => c.type === "BUTTONS");

  return (
    <>
      <PageHeader
        title={template.name}
        description="Nome e idioma nao podem ser alterados apos a criacao na Meta."
        action={
          <Link href="/templates" className="text-sm font-medium text-muted hover:text-ink">
            Voltar
          </Link>
        }
      />

      {template.status === "REJECTED" && template.rejected_reason ? (
        <div className="mb-4">
          <Alert>Rejeitado pela Meta: {template.rejected_reason}</Alert>
        </div>
      ) : null}

      <TemplateForm
        mode="edit"
        accounts={(accounts ?? []).map((account) => ({
          id: account.id,
          name: account.name ?? `WABA ${account.waba_id}`,
        }))}
        initial={{
          templateId: template.id,
          whatsappAccountId: template.whatsapp_account_id,
          name: template.name,
          language: template.language,
          category: template.category,
          header: header?.type === "HEADER" ? header.text : "",
          body: body?.type === "BODY" ? body.text : "",
          footer: footer?.type === "FOOTER" ? footer.text : "",
          samples: body?.type === "BODY" ? (body.example?.body_text?.[0] ?? []) : [],
          buttons: buttons?.type === "BUTTONS" ? (buttons.buttons as TemplateButton[]) : [],
        }}
      />
    </>
  );
}
