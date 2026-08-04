import { Badge, Card, Table, Td, Th } from "@/components/ui";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { MemberRole } from "@/lib/types";
import { formatDateTime, initials } from "@/lib/utils";

import { InviteForm, InvitationRowActions, MemberRowActions } from "./team-actions";

const ROLE_LABEL: Record<MemberRole, string> = {
  owner: "Proprietario",
  admin: "Administrador",
  member: "Membro",
};

interface MemberRow {
  id: string;
  user_id: string;
  role: MemberRole;
  status: "active" | "disabled";
  created_at: string;
  profiles: { full_name: string | null; email: string | null } | null;
}

export async function TeamTab({ session }: { session: Session }) {
  const supabase = await createClient();
  const canManage = session.role === "owner" || session.role === "admin";

  const [{ data: rawMembers }, { data: invitations }] = await Promise.all([
    supabase
      .from("organization_members")
      .select("id, user_id, role, status, created_at, profiles(full_name, email)")
      .eq("organization_id", session.organization.id)
      .order("created_at"),
    canManage
      ? supabase
          .from("invitations")
          .select("id, email, role, token, expires_at, created_at")
          .eq("organization_id", session.organization.id)
          .is("accepted_at", null)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
  ]);

  const members: MemberRow[] = (rawMembers ?? []).map((row) => ({
    ...row,
    profiles: [row.profiles].flat().find(Boolean) ?? null,
  })) as MemberRow[];

  const activeOwners = members.filter((m) => m.role === "owner" && m.status === "active").length;

  return (
    <div className="space-y-4">
      {canManage ? (
        <Card className="p-5">
          <h2 className="text-base font-semibold text-ink">Convidar para a equipe</h2>
          <p className="mt-1 text-sm text-muted">
            Geramos um link de convite valido por 7 dias. Envie-o para a pessoa por email ou
            mensagem.
          </p>
          <InviteForm />
        </Card>
      ) : null}

      <Card>
        <div className="border-b border-line px-4 py-3">
          <h2 className="text-base font-semibold text-ink">Membros</h2>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>Pessoa</Th>
              <Th>Papel</Th>
              <Th>Status</Th>
              <Th>Entrou em</Th>
              {canManage ? <Th className="text-right">Acoes</Th> : null}
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const isSelf = member.user_id === session.user.id;
              const isLastOwner = member.role === "owner" && activeOwners <= 1;
              return (
                <tr key={member.id}>
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800">
                        {initials(member.profiles?.full_name ?? member.profiles?.email)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {member.profiles?.full_name ?? "Sem nome"}
                          {isSelf ? <span className="ml-1 text-xs text-muted">(voce)</span> : null}
                        </p>
                        <p className="truncate text-xs text-muted">{member.profiles?.email}</p>
                      </div>
                    </div>
                  </Td>
                  <Td>{ROLE_LABEL[member.role]}</Td>
                  <Td>
                    <Badge tone={member.status === "active" ? "success" : "neutral"}>
                      {member.status === "active" ? "Ativo" : "Desativado"}
                    </Badge>
                  </Td>
                  <Td className="whitespace-nowrap text-muted">{formatDateTime(member.created_at)}</Td>
                  {canManage ? (
                    <Td className="text-right">
                      <MemberRowActions
                        memberId={member.id}
                        role={member.role}
                        status={member.status}
                        canChangeRole={session.role === "owner" && !isSelf}
                        disableDestructive={isSelf || isLastOwner}
                      />
                    </Td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      {canManage && (invitations ?? []).length > 0 ? (
        <Card>
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-base font-semibold text-ink">Convites pendentes</h2>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Email</Th>
                <Th>Papel</Th>
                <Th>Expira em</Th>
                <Th className="text-right">Acoes</Th>
              </tr>
            </thead>
            <tbody>
              {(invitations ?? []).map((invitation) => (
                <tr key={invitation.id}>
                  <Td className="font-medium">{invitation.email}</Td>
                  <Td>{ROLE_LABEL[invitation.role as MemberRole]}</Td>
                  <Td className="whitespace-nowrap text-muted">{formatDateTime(invitation.expires_at)}</Td>
                  <Td className="text-right">
                    <InvitationRowActions invitationId={invitation.id} token={invitation.token} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
