import Link from "next/link";

import { Alert } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { InviteActions } from "./invite-actions";

export const metadata = { title: "Convite · Send Bis" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  // O convite precisa ser legivel por quem ainda nao tem conta, entao a leitura
  // usa a service role. Sao expostos apenas o email e o nome da organizacao.
  const admin = createAdminClient();
  const { data: invitation } = await admin
    .from("invitations")
    .select("email, role, expires_at, accepted_at, organizations(name)")
    .eq("token", token)
    .maybeSingle();

  // O join do PostgREST vem como array quando o tipo nao e inferido.
  const organizationName = [invitation?.organizations].flat().find(Boolean)?.name;
  const expired = invitation ? new Date(invitation.expires_at) < new Date() : false;
  const invalid = !invitation || expired || Boolean(invitation.accepted_at);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (invalid) {
    return (
      <div className="card p-6">
        <h1 className="text-xl font-semibold text-ink">Convite indisponivel</h1>
        <div className="mt-4">
          <Alert>
            {!invitation
              ? "Nao encontramos este convite. Peca um novo link para o administrador."
              : invitation.accepted_at
                ? "Este convite ja foi utilizado."
                : "Este convite expirou. Peca um novo link para o administrador."}
          </Alert>
        </div>
        <p className="mt-6 text-center text-sm text-muted">
          <Link href="/login" className="font-medium text-brand-700 hover:underline">
            Voltar para o login
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="card p-6">
      <h1 className="text-xl font-semibold text-ink">
        Convite para {organizationName ?? "uma organizacao"}
      </h1>
      <p className="mt-1 text-sm text-muted">
        Enviado para <span className="font-medium text-ink">{invitation.email}</span> como{" "}
        {invitation.role === "admin" ? "administrador" : "membro"}.
      </p>

      <InviteActions
        token={token}
        email={invitation.email}
        loggedInEmail={user?.email ?? null}
      />
    </div>
  );
}
