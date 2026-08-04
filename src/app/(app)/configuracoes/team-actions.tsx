"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/submit-button";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import type { MemberRole } from "@/lib/types";
import {
  changeMemberRoleAction,
  inviteMemberAction,
  removeMemberAction,
  revokeInvitationAction,
  toggleMemberStatusAction,
  type ActionState,
} from "@/server/actions/settings";

export function InviteForm() {
  const [state, formAction] = useActionState<ActionState, FormData>(inviteMemberAction, {});
  const link = state.success?.match(/https?:\/\/\S+/)?.[0];

  return (
    <form action={formAction} className="mt-4 space-y-4">
      {state.error ? <Alert>{state.error}</Alert> : null}
      {link ? (
        <Alert tone="success">
          <p className="font-medium">Convite criado. Compartilhe o link:</p>
          <CopyableLink url={link} />
        </Alert>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Email" htmlFor="inviteEmail" className="flex-1">
          <Input id="inviteEmail" name="email" type="email" required placeholder="pessoa@empresa.com" />
        </Field>
        <Field label="Papel" htmlFor="inviteRole" className="sm:w-48">
          <Select id="inviteRole" name="role" defaultValue="member">
            <option value="member">Membro</option>
            <option value="admin">Administrador</option>
          </Select>
        </Field>
        <SubmitButton pendingLabel="Criando...">Convidar</SubmitButton>
      </div>
    </form>
  );
}

function CopyableLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex items-center gap-2">
      <code className="flex-1 overflow-x-auto rounded bg-white px-2 py-1 text-xs text-ink">{url}</code>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "Copiado" : "Copiar"}
      </Button>
    </div>
  );
}

export function MemberRowActions({
  memberId,
  role,
  status,
  canChangeRole,
  disableDestructive,
}: {
  memberId: string;
  role: MemberRole;
  status: "active" | "disabled";
  canChangeRole: boolean;
  disableDestructive: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {canChangeRole ? (
        <form action={changeMemberRoleAction}>
          <input type="hidden" name="memberId" value={memberId} />
          <Select
            name="role"
            defaultValue={role}
            className="h-8 w-36 py-0 text-xs"
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
            aria-label="Papel do membro"
          >
            <option value="owner">Proprietario</option>
            <option value="admin">Administrador</option>
            <option value="member">Membro</option>
          </Select>
        </form>
      ) : null}

      <form action={toggleMemberStatusAction}>
        <input type="hidden" name="memberId" value={memberId} />
        <input type="hidden" name="status" value={status === "active" ? "disabled" : "active"} />
        <Button type="submit" size="sm" variant="secondary" disabled={disableDestructive}>
          {status === "active" ? "Desativar" : "Reativar"}
        </Button>
      </form>

      <form
        action={removeMemberAction}
        onSubmit={(event) => {
          if (!confirm("Remover este membro da organizacao?")) event.preventDefault();
        }}
      >
        <input type="hidden" name="memberId" value={memberId} />
        <Button type="submit" size="sm" variant="danger" disabled={disableDestructive}>
          Excluir
        </Button>
      </form>
    </div>
  );
}

export function InvitationRowActions({
  invitationId,
  token,
}: {
  invitationId: string;
  token: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex items-center justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={async () => {
          await navigator.clipboard.writeText(`${window.location.origin}/convite/${token}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "Copiado" : "Copiar link"}
      </Button>
      <form action={revokeInvitationAction}>
        <input type="hidden" name="invitationId" value={invitationId} />
        <Button type="submit" size="sm" variant="danger">
          Cancelar
        </Button>
      </form>
    </div>
  );
}
