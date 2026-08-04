import Link from "next/link";

import { Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { getTemplateVariables } from "@/lib/meta/templates";
import { createClient } from "@/lib/supabase/server";
import type { TemplateComponent } from "@/lib/types";

import { NewBroadcastWizard } from "./wizard";

export const metadata = { title: "Novo disparo · Send Bis" };

export default async function NewBroadcastPage() {
  const session = await requireSession();
  const supabase = await createClient();

  const [{ data: templates }, { data: channels }] = await Promise.all([
    supabase
      .from("templates")
      .select("id, name, language, category, components")
      .eq("organization_id", session.organization.id)
      .eq("status", "APPROVED")
      .order("name"),
    supabase
      .from("whatsapp_channels")
      .select("id, display_phone_number, verified_name")
      .eq("organization_id", session.organization.id)
      .order("display_phone_number"),
  ]);

  const readyTemplates = (templates ?? []).map((template) => ({
    id: template.id,
    name: template.name,
    language: template.language,
    category: template.category,
    components: (template.components ?? []) as TemplateComponent[],
    variables: getTemplateVariables((template.components ?? []) as TemplateComponent[]),
  }));

  const readyChannels = (channels ?? []).map((channel) => ({
    id: channel.id,
    label: channel.display_phone_number
      ? `${channel.display_phone_number}${channel.verified_name ? ` · ${channel.verified_name}` : ""}`
      : (channel.verified_name ?? "Numero sem identificacao"),
  }));

  const blocked = readyTemplates.length === 0 || readyChannels.length === 0;

  return (
    <>
      <PageHeader
        title="Novo disparo"
        description="Escolha o template, o canal e envie a planilha de contatos."
        action={
          <Link href="/disparos" className="text-sm font-medium text-muted hover:text-ink">
            Voltar
          </Link>
        }
      />

      {blocked ? (
        <Card>
          <EmptyState
            title={
              readyChannels.length === 0
                ? "Nenhum canal conectado"
                : "Nenhum template aprovado"
            }
            description={
              readyChannels.length === 0
                ? "Cadastre as credenciais da Meta e sincronize as conexoes para ter um numero de envio."
                : "Voce precisa de pelo menos um template com status Aprovado para disparar."
            }
            action={
              <Link href={readyChannels.length === 0 ? "/configuracoes?aba=meta" : "/templates"}>
                <Button variant="secondary">
                  {readyChannels.length === 0 ? "Ir para Configuracoes" : "Ir para Templates"}
                </Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <NewBroadcastWizard templates={readyTemplates} channels={readyChannels} />
      )}
    </>
  );
}
