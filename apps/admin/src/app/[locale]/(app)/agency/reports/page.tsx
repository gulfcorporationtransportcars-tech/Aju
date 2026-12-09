import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, Empty, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, number } from "@/lib/format";
import { load, staffPage } from "@/lib/me";
import { adClients } from "@/lib/options";

interface Report {
  id: string;
  adClientId: string | null;
  period: string;
  status: string;
  recommendations: string | null;
  summary: { totals?: { impressions: number; clicks: number; leads: number; spendAed: string; revenueAed: string; ctrPct: string; cplAed: string; roas: string } } | null;
}

export default async function ClientReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const ta = await getTranslations("agency");
  const manage = hasPermission(me.permissions, "agency:manage");
  const [reports, clients] = await Promise.all([load(locale, () => api<Report[]>("/agency/reports")), adClients()]);
  const clientName = new Map(clients.map((c) => [c.value, c.label]));
  return (
    <>
      <PageTitle title={t("agency")} subtitle={ta("reportsHelp")} />
      <ModuleNav module="agency" active="clientReports" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-3">
          {reports.length === 0 && <Empty>{ta("noReports")}</Empty>}
          {reports.map((r) => {
            const k = r.summary?.totals;
            return (
              <Card
                key={r.id}
                title={`${r.adClientId ? (clientName.get(r.adClientId) ?? "") : ""} · ${r.period}`}
                action={
                  <span className="flex items-center gap-2">
                    <Status value={r.status} />
                    {manage && r.status === "READY" && <ActionButton action="reportSend" id={r.id} />}
                    <a href={`/api/files/pdf/report/${r.id}`} className="rounded-md border border-line px-3 py-1.5 text-xs hover:border-gold-deep">
                      PDF
                    </a>
                  </span>
                }
              >
                {k && (
                  <p className="text-sm">
                    {ta("reportLine", { impressions: number(k.impressions, locale), clicks: number(k.clicks, locale), leads: number(k.leads, locale), spend: aed(k.spendAed, locale, { decimals: 0 }), roas: k.roas })}
                  </p>
                )}
                {r.recommendations && <p className="mt-2 text-sm text-muted">{r.recommendations}</p>}
              </Card>
            );
          })}
        </div>
        {manage && (
          <Card title={ta("newReport")}>
            <Form form="reportCreate" options={{ adClients: clients }} defaults={{ period: new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 7) }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
