"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import {
  changePasswordAction,
  updateProfileAction,
  type ActionState,
} from "@/server/actions/settings";

export function ProfileForm({ fullName, email }: { fullName: string; email: string }) {
  const [state, formAction] = useActionState<ActionState, FormData>(updateProfileAction, {});

  return (
    <form action={formAction} className="mt-4 max-w-md space-y-4">
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}

      <Field label="Nome" htmlFor="fullName">
        <Input id="fullName" name="fullName" defaultValue={fullName} required autoComplete="name" />
      </Field>

      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" defaultValue={email} required autoComplete="email" />
      </Field>

      <SubmitButton pendingLabel="Salvando...">Salvar alteracoes</SubmitButton>
    </form>
  );
}

export function PasswordForm() {
  const [state, formAction] = useActionState<ActionState, FormData>(changePasswordAction, {});

  return (
    <form action={formAction} className="mt-4 max-w-md space-y-4">
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}

      <Field label="Nova senha" htmlFor="password">
        <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
      </Field>

      <Field label="Confirmar nova senha" htmlFor="passwordConfirmation">
        <Input
          id="passwordConfirmation"
          name="passwordConfirmation"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
        />
      </Field>

      <SubmitButton pendingLabel="Alterando...">Alterar senha</SubmitButton>
    </form>
  );
}
