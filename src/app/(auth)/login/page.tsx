import Link from "next/link";

import { LoginForm } from "./login-form";

export const metadata = { title: "Entrar · Send Bis" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const { redirect } = await searchParams;

  return (
    <div className="card p-6">
      <h1 className="text-xl font-semibold text-ink">Entrar</h1>
      <p className="mt-1 text-sm text-muted">Acesse a sua conta para gerenciar os disparos.</p>

      <LoginForm redirectTo={redirect} />

      <p className="mt-6 text-center text-sm text-muted">
        Ainda nao tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-brand-700 hover:underline">
          Criar organizacao
        </Link>
      </p>
    </div>
  );
}
