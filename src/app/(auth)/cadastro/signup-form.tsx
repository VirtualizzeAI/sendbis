"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import { signupAction, type ActionState } from "@/server/actions/auth";

export function SignupForm() {
  const [state, formAction] = useActionState<ActionState, FormData>(signupAction, {});

  return (
    <form action={formAction} className="mt-6 space-y-4">
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}

      <Field label="Seu nome" htmlFor="fullName">
        <Input id="fullName" name="fullName" required autoComplete="name" placeholder="Maria Silva" />
      </Field>

      <Field label="Nome da organizacao" htmlFor="organizationName">
        <Input id="organizationName" name="organizationName" required placeholder="Minha Empresa" />
      </Field>

      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" required autoComplete="email" placeholder="voce@empresa.com" />
      </Field>

      <Field label="Senha" htmlFor="password" hint="Minimo de 8 caracteres.">
        <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
      </Field>

      <SubmitButton className="w-full" pendingLabel="Criando...">
        Criar conta
      </SubmitButton>
    </form>
  );
}
