"use client";

import { useState, useTransition } from "react";

import { Alert, Button } from "@/components/ui";
import { syncConnectionsAction, type ActionState } from "@/server/actions/settings";

export function SyncConnectionsButton() {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<ActionState>({});

  return (
    <div className="flex flex-col items-end gap-2">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setState({});
            setState(await syncConnectionsAction());
          })
        }
      >
        {pending ? "Sincronizando..." : "Sincronizar com a Meta"}
      </Button>
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}
    </div>
  );
}
