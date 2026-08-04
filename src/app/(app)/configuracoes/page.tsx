import Link from "next/link";

import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { cn } from "@/lib/utils";

import { ConnectionsTab } from "./connections-tab";
import { MetaTab } from "./meta-tab";
import { ProfileTab } from "./profile-tab";
import { TeamTab } from "./team-tab";

export const metadata = { title: "Configuracoes · Send Bis" };

const TABS = [
  { id: "conexoes", label: "Conexoes" },
  { id: "equipe", label: "Equipe" },
  { id: "meta", label: "Meta" },
  { id: "perfil", label: "Perfil" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string }>;
}) {
  const { aba } = await searchParams;
  const active: TabId = TABS.find((tab) => tab.id === aba)?.id ?? "conexoes";
  const session = await requireSession();

  return (
    <>
      <PageHeader title="Configuracoes" description={`Organizacao ${session.organization.name}`} />

      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((tab) => (
          <Link
            key={tab.id}
            href={`/configuracoes?aba=${tab.id}`}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
              active === tab.id
                ? "border-brand-600 text-brand-700"
                : "border-transparent text-muted hover:text-ink",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {active === "conexoes" ? <ConnectionsTab session={session} /> : null}
      {active === "equipe" ? <TeamTab session={session} /> : null}
      {active === "meta" ? <MetaTab session={session} /> : null}
      {active === "perfil" ? <ProfileTab session={session} /> : null}
    </>
  );
}
