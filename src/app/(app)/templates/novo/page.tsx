import Link from "next/link";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { TemplateForm } from "../template-form";

export const metadata = { title: "Novo template · Send Bis" };

export default async function NewTemplatePage() {
  const session = await requireSession();
  const supabase = await createClient();

  const { data: accounts } = await supabase
    .from("whatsapp_accounts")
    .select("id, name, waba_id")
    .eq("organization_id", session.organization.id)
    .order("name");

  if (!accounts?.length) redirect("/templates");

  return (
    <>
      <PageHeader
        title="Novo template"
        description="Siga os padroes da Meta. Apos criar, o template entra em analise."
        action={
          <Link href="/templates" className="text-sm font-medium text-muted hover:text-ink">
            Voltar
          </Link>
        }
      />

      <TemplateForm
        mode="create"
        accounts={accounts.map((account) => ({
          id: account.id,
          name: account.name ?? `WABA ${account.waba_id}`,
        }))}
        initial={{
          whatsappAccountId: accounts[0].id,
          name: "",
          language: "pt_BR",
          category: "MARKETING",
          header: "",
          body: "",
          footer: "",
          samples: [],
          buttons: [],
        }}
      />
    </>
  );
}
