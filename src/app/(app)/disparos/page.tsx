import Link from "next/link";

import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  Table,
  Td,
  Th,
} from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { TEMPLATE_CATEGORY_LABELS } from "@/lib/meta/templates";
import { createClient } from "@/lib/supabase/server";
import type { BroadcastStatus } from "@/lib/types";
import { formatDateTime, formatNumber } from "@/lib/utils";

import { BROADCAST_STATUS_LABEL, BROADCAST_STATUS_TONE } from "./status";

export const metadata = { title: "Disparos · Send Bis" };

export default async function BroadcastsPage() {
  const session = await requireSession();
  const supabase = await createClient();

  const { data: broadcasts } = await supabase
    .from("broadcasts")
    .select(
      "id, name, status, total_recipients, sent_count, delivered_count, failed_count, created_at, templates(name, category)",
    )
    .eq("organization_id", session.organization.id)
    .order("created_at", { ascending: false });

  return (
    <>
      <PageHeader
        title="Disparos"
        description="Acompanhe as campanhas enviadas e crie novos disparos."
        action={
          <Link href="/disparos/novo">
            <Button>Novo disparo</Button>
          </Link>
        }
      />

      {(broadcasts ?? []).length === 0 ? (
        <Card>
          <EmptyState
            title="Nenhum disparo ainda"
            description="Crie o primeiro disparo escolhendo um template aprovado e enviando a planilha de contatos."
            action={
              <Link href="/disparos/novo">
                <Button>Criar disparo</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Nome</Th>
                <Th>Categoria</Th>
                <Th>Status</Th>
                <Th>Envios</Th>
                <Th>Criado em</Th>
              </tr>
            </thead>
            <tbody>
              {(broadcasts ?? []).map((broadcast) => {
                const template = [broadcast.templates].flat().find(Boolean);
                return (
                  <tr key={broadcast.id} className="hover:bg-canvas">
                    <Td>
                      <Link href={`/disparos/${broadcast.id}`} className="block font-medium hover:underline">
                        {broadcast.name}
                      </Link>
                      <span className="text-xs text-muted">{template?.name ?? "Template removido"}</span>
                    </Td>
                    <Td>
                      {template?.category
                        ? (TEMPLATE_CATEGORY_LABELS[template.category] ?? template.category)
                        : "—"}
                    </Td>
                    <Td>
                      <Badge tone={BROADCAST_STATUS_TONE[broadcast.status as BroadcastStatus]}>
                        {BROADCAST_STATUS_LABEL[broadcast.status as BroadcastStatus]}
                      </Badge>
                    </Td>
                    <Td className="w-48">
                      <div className="flex items-center gap-2">
                        <span className="whitespace-nowrap text-sm tabular-nums">
                          {formatNumber(broadcast.sent_count)}/{formatNumber(broadcast.total_recipients)}
                        </span>
                        {broadcast.failed_count > 0 ? (
                          <Link
                            href={`/disparos/${broadcast.id}?status=falhas`}
                            className="text-xs text-red-600 hover:underline"
                          >
                            {formatNumber(broadcast.failed_count)} nao enviado(s)
                          </Link>
                        ) : null}
                      </div>
                      <div className="mt-1.5">
                        <ProgressBar value={broadcast.sent_count} total={broadcast.total_recipients} />
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(broadcast.created_at)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
