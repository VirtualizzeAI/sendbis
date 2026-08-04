"use client";

import { renderTemplateText } from "@/lib/meta/templates";
import type { TemplateComponent } from "@/lib/types";

/**
 * Renderiza o template como ele chega no WhatsApp, usando os exemplos das
 * variaveis. E o mesmo componente da listagem e do formulario de criacao.
 */
export function TemplatePreview({
  components,
  values = {},
}: {
  components: TemplateComponent[];
  values?: Record<string, string>;
}) {
  const header = components.find((c) => c.type === "HEADER");
  const body = components.find((c) => c.type === "BODY");
  const footer = components.find((c) => c.type === "FOOTER");
  const buttons = components.find((c) => c.type === "BUTTONS");

  return (
    <div className="rounded-xl bg-[#e6ddd4] p-4">
      <div className="mx-auto max-w-sm">
        <div className="relative rounded-lg rounded-tl-none bg-white px-3 py-2 shadow-sm">
          {header && header.type === "HEADER" ? (
            <p className="mb-1 text-sm font-semibold text-ink">{header.text}</p>
          ) : null}

          {body && body.type === "BODY" ? (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
              {renderTemplateText(body.text, values)}
            </p>
          ) : (
            <p className="text-sm italic text-muted">Escreva o corpo da mensagem…</p>
          )}

          {footer && footer.type === "FOOTER" ? (
            <p className="mt-1.5 text-xs text-muted">{footer.text}</p>
          ) : null}

          <span className="mt-1 block text-right text-[10px] text-muted">
            {new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>

        {buttons && buttons.type === "BUTTONS" && buttons.buttons.length > 0 ? (
          <div className="mt-1 space-y-1">
            {buttons.buttons.map((button, index) => (
              <div
                key={`${button.text}-${index}`}
                className="rounded-lg bg-white px-3 py-2 text-center text-sm font-medium text-[#00a5f4] shadow-sm"
              >
                {button.type === "URL" ? "🔗 " : button.type === "PHONE_NUMBER" ? "📞 " : ""}
                {button.text}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
