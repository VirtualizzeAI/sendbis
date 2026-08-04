import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import type { MemberRole, Organization } from "@/lib/types";

export const ORG_COOKIE = "sendbis_org";

export interface Session {
  user: User;
  organization: Organization;
  role: MemberRole;
  /** Organizacoes das quais o usuario participa (para o seletor no topo). */
  organizations: Organization[];
}

/** Usuario autenticado ou redireciona para o login. */
export async function requireUser(): Promise<User> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Sessao completa: usuario + organizacao ativa + papel.
 * Quem esta autenticado mas ainda nao pertence a nenhuma organizacao cai em
 * /sem-organizacao, que explica como entrar por convite.
 */
export async function requireSession(): Promise<Session> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: memberships } = await supabase
    .from("organization_members")
    .select("role, organization_id, organizations(id, name, slug, created_at)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  const rows = (memberships ?? []).filter((m) => m.organizations) as unknown as Array<{
    role: MemberRole;
    organization_id: string;
    organizations: Organization;
  }>;

  if (rows.length === 0) redirect("/sem-organizacao");

  const cookieStore = await cookies();
  const preferred = cookieStore.get(ORG_COOKIE)?.value;
  const active = rows.find((r) => r.organization_id === preferred) ?? rows[0];

  return {
    user,
    organization: active.organizations,
    role: active.role,
    organizations: rows.map((r) => r.organizations),
  };
}

const ROLE_WEIGHT: Record<MemberRole, number> = { member: 1, admin: 2, owner: 3 };

export function hasRole(role: MemberRole, minimum: MemberRole): boolean {
  return ROLE_WEIGHT[role] >= ROLE_WEIGHT[minimum];
}

/** Garante papel minimo dentro da organizacao ativa. */
export async function requireRole(minimum: MemberRole): Promise<Session> {
  const session = await requireSession();
  if (!hasRole(session.role, minimum)) {
    throw new Error("Voce nao tem permissao para esta acao.");
  }
  return session;
}
