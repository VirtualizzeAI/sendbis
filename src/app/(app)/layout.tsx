import { AppShell } from "@/components/app-shell";
import { requireSession } from "@/lib/auth";
import { logoutAction, switchOrganizationAction } from "@/server/actions/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();

  return (
    <AppShell
      organization={session.organization}
      organizations={session.organizations}
      userName={(session.user.user_metadata?.full_name as string) || session.user.email || "Usuario"}
      userEmail={session.user.email ?? ""}
      onSwitchOrganization={switchOrganizationAction}
      onLogout={logoutAction}
    >
      {children}
    </AppShell>
  );
}
