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
import { createClient } from "@/lib/supabase/server";
import type { BroadcastStatus } from "@/lib/types";
import { cn, formatDateTime, formatNumber } from "@/lib/utils";

import { BROADCAST_STATUS_LABEL, BROADCAST_STATUS_TONE } from "../disparos/status";

export const metadata = { title: "Dashboard · Send Bis" };

export default async function DashboardPage() {
  const session = await requireSession();
  const supabase = await createClient();

  const [{ data: stats }, { data: recent }] = await Promise.all([
    supabase
      .from("dashboard_stats")
      .select("total_broadcasts, total_sent, total_failed, total_recipients")
      .eq("organization_id", session.organization.id)
      .maybeSingle(),
    supabase
      .from("broadcasts")
      .select(
        `id, name, status, total_recipients, sent_count, created_at,
         templates(name), profiles:created_by(full_name, email)`,
      )
      .eq("organization_id", session.organization.id)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const totals = stats ?? {
    total_broadcasts: 0,
    total_sent: 0,
    total_failed: 0,
    total_recipients: 0,
  };

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Visao geral dos disparos de ${session.organization.name}.`}
        action={
          <Link href="/disparos/novo">
            <Button>Novo disparo</Button>
          </Link>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Disparos realizados" value={totals.total_broadcasts} />
        <StatCard label="Total de envios" value={totals.total_sent} accent />
        <StatCard label="Nao enviados" value={totals.total_failed} danger />
        <StatCard label="Contatos na base" value={totals.total_recipients} />
      </div>

      <Card>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-base font-semibold text-ink">Ultimos disparos</h2>
          <Link href="/disparos" className="text-sm font-medium text-brand-700 hover:underline">
            Ver todos
          </Link>
        </div>

        {(recent ?? []).length === 0 ? (
          <EmptyState
            title="Nenhum disparo realizado"
            description="Assim que voce enviar a primeira campanha, ela aparece aqui."
            action={
              <Link href="/disparos/novo">
                <Button>Criar disparo</Button>
              </Link>
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nome</Th>
                <Th>Template</Th>
                <Th>Usuario</Th>
                <Th>Data e hora</Th>
                <Th>Enviados / base</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {(recent ?? []).map((broadcast) => {
                const template = [broadcast.templates].flat().find(Boolean);
                const author = [broadcast.profiles].flat().find(Boolean);
                return (
                  <tr key={broadcast.id} className="hover:bg-canvas">
                    <Td>
                      <Link href={`/disparos/${broadcast.id}`} className="font-medium hover:underline">
                        {broadcast.name}
                      </Link>
                    </Td>
                    <Td className="text-muted">{template?.name ?? "—"}</Td>
                    <Td className="text-muted">{author?.full_name ?? author?.email ?? "—"}</Td>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(broadcast.created_at)}</Td>
                    <Td className="w-40">
                      <span className="text-sm tabular-nums">
                        {formatNumber(broadcast.sent_count)}/{formatNumber(broadcast.total_recipients)}
                      </span>
                      <div className="mt-1.5">
                        <ProgressBar value={broadcast.sent_count} total={broadcast.total_recipients} />
                      </div>
                    </Td>
                    <Td>
                      <Badge tone={BROADCAST_STATUS_TONE[broadcast.status as BroadcastStatus]}>
                        {BROADCAST_STATUS_LABEL[broadcast.status as BroadcastStatus]}
                      </Badge>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}

function StatCard({
  label,
  value,
  accent,
  danger,
}: {
  label: string;
  value: number;
  accent?: boolean;
  danger?: boolean;
}) {
  return (
    <Card className="p-5">
      <p className="text-sm text-muted">{label}</p>
      <p
        className={cn(
          "mt-1 text-3xl font-semibold tabular-nums",
          accent ? "text-brand-700" : danger && value > 0 ? "text-red-600" : "text-ink",
        )}
      >
        {formatNumber(value)}
      </p>
    </Card>
  );
}
