import Link from "next/link";

import { SignupForm } from "./signup-form";

export const metadata = { title: "Criar conta · Send Bis" };

export default function SignupPage() {
  return (
    <div className="card p-6">
      <h1 className="text-xl font-semibold text-ink">Criar organizacao</h1>
      <p className="mt-1 text-sm text-muted">
        Voce sera o administrador e podera convidar a equipe depois.
      </p>

      <SignupForm />

      <p className="mt-6 text-center text-sm text-muted">
        Ja tem conta?{" "}
        <Link href="/login" className="font-medium text-brand-700 hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}
