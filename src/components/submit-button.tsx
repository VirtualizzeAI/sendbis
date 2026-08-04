"use client";

import { useFormStatus } from "react-dom";

import { Button, type ButtonProps } from "@/components/ui";

/** Botao de submit que se desabilita sozinho enquanto a action roda. */
export function SubmitButton({ children, pendingLabel, ...props }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? (pendingLabel ?? "Aguarde...") : children}
    </Button>
  );
}
