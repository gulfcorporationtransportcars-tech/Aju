import { getTranslations } from "next-intl/server";
import { BarList } from "@/components/BarList";
import { EnumText, Status } from "@/components/detail";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date, number } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Kpis } from "../types";

interface Overview {
  total: Kpis;
  campaigns: (Kpis & { id: string; code: string; name: string; status: string; ownerType: string; seasonTag: string | null })[];
}

/** Every campaign in a period, best return on ad spend first. */
export default async function MarketingAnalyticsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const ta = await getTranslations("adResults");
  const tu = await getTranslations("ui");
  const ok = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");
  const now = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
  const from = ok(sp.from) ? sp.from! : `${now.slice(0, 7)}-01`;
  const to = ok(sp.to) ? sp.to! : now;
  const ownerType = sp.ownerType === "AGENCY_CLIENT" ? "AGENCY_CLIENT" : "IN_HOUSE";
  const d = await load(locale, () => api<Overview>("/marketing/analytics", { query: { from: `${from}T00:00:00+04:00`, to: `${to}T23:59:59+04:00`, ownerType } }));
  const fmt = (v: string) => aed(v, locale, { decimals: 0 });
  const withSpend = d.campaigns.filter((c) => Number(c.spendAed) > 0 || Number(c.revenueAed) > 0);
  return (
    <>
      <PageTitle title={t("marketingAnalytics")} subtitle={ta("help", { from: date(from, locale), to: date(to, locale) })} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{tu("from")}</span>
          <input type="date" name="from" defaultValue={from} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{tu("to")}</span>
          <input type="date" name="to" defaultValue={to} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{ta("whose")}</span>
          <select name="ownerType" defaultValue={ownerType} className="rounded-md border border-line bg-paper px-3 py-2 text-sm">
            <option value="IN_HOUSE">LUXORA</option>
            <option value="AGENCY_CLIENT">{ta("clients")}</option>
          </select>
        </label>
        <button className="rounded-md border border-line bg-paper px-3 py-2 text-sm">{tu("show")}</button>
      </form>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={ta("spend")} value={fmt(d.total.spendAed)} />
        <Kpi label={ta("revenue")} value={fmt(d.total.revenueAed)} note={`ROAS ${d.total.roas}`} tone={Number(d.total.spendAed) ? (Number(d.total.roas) >= 1 ? "good" : "warning") : undefined} />
        <Kpi label={ta("clicks")} value={number(d.total.clicks, locale)} note={`CTR ${d.total.ctrPct}% · CPC ${aed(d.total.cpcAed, locale)}`} />
        <Kpi label={ta("leads")} value={number(d.total.leads, locale)} note={`CPL ${aed(d.total.cplAed, locale)}`} />
      </div>
      {withSpend.length > 0 && (
        <div className="mb-4 grid gap-4 md:grid-cols-2">
          <Card title={ta("spendByCampaign")}>
            <BarList rows={withSpend.map((c) => ({ key: c.id, label: c.name, amountAed: c.spendAed }))} locale={locale} caption={ta("spendByCampaign")} tableLabel={ta("showTable")} amountLabel={ta("spend")} shareLabel={ta("share")} />
          </Card>
          <Card title={ta("revenueByCampaign")}>
            <BarList rows={withSpend.map((c) => ({ key: c.id, label: c.name, amountAed: c.revenueAed }))} locale={locale} caption={ta("revenueByCampaign")} tableLabel={ta("showTable")} amountLabel={ta("revenue")} shareLabel={ta("share")} />
          </Card>
        </div>
      )}
      <DataTable
        rows={d.campaigns}
        href={(c) => `/marketing/campaigns/${c.id}`}
        empty={ta("none")}
        columns={[
          { key: "name" },
          { key: "seasonTag", render: (c) => <EnumText value={c.seasonTag} />, wideOnly: true },
          { key: "impressions", align: "end", render: (c) => number(c.impressions, locale), wideOnly: true },
          { key: "ctrPct", align: "end", render: (c) => `${c.ctrPct}%` },
          { key: "leads", align: "end" },
          { key: "spendAed", align: "end", render: (c) => fmt(c.spendAed) },
          { key: "revenueAed", align: "end", render: (c) => fmt(c.revenueAed) },
          { key: "roas", align: "end", render: (c) => <strong>{c.roas}</strong> },
          { key: "status", render: (c) => <Status value={c.status} /> },
        ]}
      />
    </>
  );
}
