import Link from "next/link";

import { Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Template } from "@/lib/types";

import { TemplatesTable } from "./templates-table";
import { SyncTemplatesButton } from "./sync-templates-button";

export const metadata = { title: "Templates · Send Bis" };

export default async function TemplatesPage() {
  const session = await requireSession();
  const supabase = await createClient();

  const [{ data: templates }, { count: accountCount }] = await Promise.all([
    supabase
      .from("templates")
      .select("id, name, language, category, status, components, variables, rejected_reason, updated_at")
      .eq("organization_id", session.organization.id)
      .order("updated_at", { ascending: false }),
    supabase
      .from("whatsapp_accounts")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", session.organization.id),
  ]);

  const hasAccounts = (accountCount ?? 0) > 0;

  return (
    <>
      <PageHeader
        title="Templates"
        description="Modelos aprovados pela Meta que podem ser usados nos disparos."
        action={
          <div className="flex gap-2">
            <SyncTemplatesButton />
            {hasAccounts ? (
              <Link href="/templates/novo">
                <Button>Novo template</Button>
              </Link>
            ) : null}
          </div>
        }
      />

      {!hasAccounts ? (
        <Card>
          <EmptyState
            title="Conecte uma conta WhatsApp primeiro"
            description="Cadastre as credenciais da Meta e sincronize as conexoes para poder criar templates."
            action={
              <Link href="/configuracoes?aba=meta" className="text-sm font-medium text-brand-700 hover:underline">
                Ir para Configuracoes
              </Link>
            }
          />
        </Card>
      ) : (templates ?? []).length === 0 ? (
        <Card>
          <EmptyState
            title="Nenhum template ainda"
            description="Crie um template seguindo os padroes da Meta ou sincronize os que ja existem na sua WABA."
            action={
              <Link href="/templates/novo">
                <Button>Criar template</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <TemplatesTable templates={(templates ?? []) as unknown as Template[]} />
      )}
    </>
  );
}
