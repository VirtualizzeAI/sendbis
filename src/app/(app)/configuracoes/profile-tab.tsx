import { Card } from "@/components/ui";
import type { Session } from "@/lib/auth";

import { PasswordForm, ProfileForm } from "./profile-forms";

export function ProfileTab({ session }: { session: Session }) {
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-base font-semibold text-ink">Seus dados</h2>
        <p className="mt-1 text-sm text-muted">
          Trocar o email exige confirmacao pela caixa de entrada do novo endereco.
        </p>
        <ProfileForm
          fullName={(session.user.user_metadata?.full_name as string) ?? ""}
          email={session.user.email ?? ""}
        />
      </Card>

      <Card className="p-5">
        <h2 className="text-base font-semibold text-ink">Senha</h2>
        <p className="mt-1 text-sm text-muted">Use pelo menos 8 caracteres.</p>
        <PasswordForm />
      </Card>
    </div>
  );
}
