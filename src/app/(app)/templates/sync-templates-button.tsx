"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui";
import { syncTemplatesAction, type ActionState } from "@/server/actions/templates";

export function SyncTemplatesButton() {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<ActionState>({});

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() => startTransition(async () => setState(await syncTemplatesAction()))}
      >
        {pending ? "Sincronizando..." : "Sincronizar"}
      </Button>
      {state.error ? <span className="text-xs text-red-600">{state.error}</span> : null}
      {state.success ? <span className="text-xs text-brand-700">{state.success}</span> : null}
    </div>
  );
}
