import { getTranslations } from "next-intl/server";
import { KpiGrid } from "@/components/portal/Kpis";
import { Card, PageTitle, StatusPill, Table, toneOf } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date, number } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { ClientCampaign, Kpis } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("navCampaigns") };
}

interface Detail extends Omit<ClientCampaign, "performance"> {
  channels: { channel: string; budgetAed: string | null }[];
  performance: { totals: Kpis; byChannel: (Kpis & { channel: string })[] };
}

export default async function ClientCampaign({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = await params;
  const { locale } = await portalPage(params, "AD_CLIENT", `/client/campaigns/${id}`);
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const c = await load(locale, () => api<Detail>(`/portal/client/campaigns/${encodeURIComponent(id)}`));
  return (
    <>
      <PageTitle title={c.name} subtitle={t("period", { start: date(c.startDate, locale), end: date(c.endDate, locale) })} actions={<StatusPill tone={toneOf(c.status)} label={te.has(c.status) ? te(c.status) : c.status} />} />
      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{t("budget")}</p>
          <p className="font-heading text-2xl font-semibold tabular-nums">{aed(c.budgetAed, locale)}</p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{t("spent")}</p>
          <p className="font-heading text-2xl font-semibold tabular-nums">{aed(c.performance.totals.spendAed, locale)}</p>
        </Card>
      </div>
      <KpiGrid k={c.performance.totals} />
      <div className="mt-6">
        <Card title={t("byChannel")}>
          <Table
            empty="—"
            head={[{ label: t("channel") }, { label: t("spend"), end: true }, { label: t("impressions"), end: true }, { label: t("clicks"), end: true }, { label: t("leads"), end: true }, { label: t("cpl"), end: true }]}
            rows={c.performance.byChannel.map((r) => ({
              key: r.channel,
              cells: [te.has(r.channel) ? te(r.channel) : r.channel, aed(r.spendAed, locale), number(r.impressions, locale), number(r.clicks, locale), number(r.leads, locale), aed(r.cplAed, locale)],
            }))}
          />
        </Card>
      </div>
    </>
  );
}
