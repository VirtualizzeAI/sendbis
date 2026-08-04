"use client";

import { useActionState, useState, useTransition } from "react";

import { SubmitButton } from "@/components/submit-button";
import { Alert, Button, Field, Input } from "@/components/ui";
import {
  removeMetaCredentialsAction,
  saveMetaCredentialsAction,
  type ActionState,
} from "@/server/actions/settings";

export function MetaCredentialsForm({
  initial,
}: {
  initial: {
    businessId: string;
    graphVersion: string;
    tokenLast4: string | null;
    hasAppSecret: boolean;
    hasToken: boolean;
  };
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(saveMetaCredentialsAction, {});
  const [removeState, setRemoveState] = useState<ActionState>({});
  const [removing, startRemoving] = useTransition();

  return (
    <>
      <form action={formAction} className="mt-5 space-y-4">
        {state.error ? <Alert>{state.error}</Alert> : null}
        {state.success ? <Alert tone="success">{state.success}</Alert> : null}
        {removeState.success ? <Alert tone="success">{removeState.success}</Alert> : null}

        <Field
          label="ID da Business Manager"
          htmlFor="businessId"
          hint="Encontrado em business.facebook.com > Configuracoes do negocio > Informacoes."
        >
          <Input
            id="businessId"
            name="businessId"
            required
            inputMode="numeric"
            defaultValue={initial.businessId}
            placeholder="123456789012345"
          />
        </Field>

        <Field
          label="Token da API (System User)"
          htmlFor="accessToken"
          hint={
            initial.hasToken
              ? `Ha um token salvo${initial.tokenLast4 ? ` terminado em ${initial.tokenLast4}` : ""}. Deixe em branco para manter.`
              : "Token permanente de um System User com acesso as WABAs."
          }
        >
          <Input
            id="accessToken"
            name="accessToken"
            type="password"
            autoComplete="off"
            required={!initial.hasToken}
            placeholder={initial.hasToken ? "•••••••••••••••" : "EAAG..."}
          />
        </Field>

        <Field
          label="App Secret (opcional)"
          htmlFor="appSecret"
          hint={
            initial.hasAppSecret
              ? "Ja existe um app secret salvo. Preencha apenas para substituir."
              : "Usado para validar a assinatura dos webhooks de status."
          }
        >
          <Input id="appSecret" name="appSecret" type="password" autoComplete="off" placeholder="••••••" />
        </Field>

        <Field
          label="Versao da Graph API"
          htmlFor="graphVersion"
          hint="Mantenha a versao usada pelo seu app na Meta."
        >
          <Input id="graphVersion" name="graphVersion" defaultValue={initial.graphVersion} placeholder="v22.0" />
        </Field>

        <div className="flex flex-wrap gap-2">
          <SubmitButton pendingLabel="Validando com a Meta...">Salvar e validar</SubmitButton>
          {initial.hasToken ? (
            <Button
              type="button"
              variant="danger"
              disabled={removing}
              onClick={() =>
                startRemoving(async () => setRemoveState(await removeMetaCredentialsAction()))
              }
            >
              {removing ? "Removendo..." : "Remover credenciais"}
            </Button>
          ) : null}
        </div>
      </form>
    </>
  );
}
