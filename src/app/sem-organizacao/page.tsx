import { Logo } from "@/components/logo";
import { Button } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { logoutAction } from "@/server/actions/auth";

export const metadata = { title: "Sem organizacao · Send Bis" };

export default async function NoOrganizationPage() {
  const user = await requireUser();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6 text-center">
          <h1 className="text-xl font-semibold text-ink">Voce ainda nao esta em uma organizacao</h1>
          <p className="mt-2 text-sm text-muted">
            A conta <span className="font-medium text-ink">{user.email}</span> foi criada, mas ainda
            nao pertence a nenhuma organizacao. Peca ao administrador que envie um convite para este
            email — o link chega em Configuracoes &gt; Equipe.
          </p>
          <form action={logoutAction} className="mt-6">
            <Button type="submit" variant="secondary" className="w-full">
              Sair
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
