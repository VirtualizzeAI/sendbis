"use client";

import Link from "next/link";
import { useActionState } from "react";

import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";
import {
  acceptInviteAction,
  acceptInviteWithSignupAction,
  type ActionState,
} from "@/server/actions/auth";

export function InviteActions({
  token,
  email,
  loggedInEmail,
}: {
  token: string;
  email: string;
  loggedInEmail: string | null;
}) {
  const [acceptState, acceptForm] = useActionState<ActionState, FormData>(acceptInviteAction, {});
  const [signupState, signupForm] = useActionState<ActionState, FormData>(
    acceptInviteWithSignupAction,
    {},
  );

  if (loggedInEmail) {
    const mismatch = loggedInEmail.toLowerCase() !== email.toLowerCase();
    return (
      <form action={acceptForm} className="mt-6 space-y-4">
        <input type="hidden" name="token" value={token} />
        {acceptState.error ? <Alert>{acceptState.error}</Alert> : null}
        {mismatch ? (
          <Alert tone="info">
            Voce esta logado como <strong>{loggedInEmail}</strong>, mas o convite foi enviado para{" "}
            <strong>{email}</strong>. Saia da conta atual e entre com o email convidado.
          </Alert>
        ) : null}
        <SubmitButton className="w-full" disabled={mismatch} pendingLabel="Entrando...">
          Aceitar convite
        </SubmitButton>
      </form>
    );
  }

  return (
    <form action={signupForm} className="mt-6 space-y-4">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="email" value={email} />
      {signupState.error ? <Alert>{signupState.error}</Alert> : null}
      {signupState.success ? <Alert tone="success">{signupState.success}</Alert> : null}

      <Field label="Email">
        <Input value={email} readOnly disabled />
      </Field>

      <Field label="Seu nome" htmlFor="fullName">
        <Input id="fullName" name="fullName" required autoComplete="name" />
      </Field>

      <Field label="Senha" htmlFor="password" hint="Minimo de 8 caracteres.">
        <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
      </Field>

      <SubmitButton className="w-full" pendingLabel="Criando...">
        Criar conta e entrar
      </SubmitButton>

      <p className="text-center text-sm text-muted">
        Ja tem conta?{" "}
        <Link href={`/login?redirect=/convite/${token}`} className="font-medium text-brand-700 hover:underline">
          Entrar para aceitar
        </Link>
      </p>
    </form>
  );
}
