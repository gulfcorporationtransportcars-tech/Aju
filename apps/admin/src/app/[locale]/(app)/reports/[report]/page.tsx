import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackLink, EnumText } from "@/components/detail";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";

type Line = { code: string; name: string; amount: string };
const RANGE = new Set(["profit-loss", "profit-by-brand", "sales-summary"]);
const AS_OF = new Set(["balance-sheet", "trial-balance"]);

/** Start of this year and today (Dubai), the default period. */
function thisYear() {
  const now = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
  return { from: `${now.slice(0, 4)}-01-01`, to: now };
}

function Section({ title, lines, fmt }: { title: string; lines: Line[]; fmt: (v: string) => string }) {
  return (
    <div className="mb-4">
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{title}</p>
      <table className="w-full text-sm">
        <tbody className="divide-y divide-line">
          {lines.map((l) => (
            <tr key={l.code + l.name}>
              <td className="py-1.5">
                <span dir="ltr" className="me-2 text-muted">
                  {l.code}
                </span>
                {l.name}
              </td>
              <td className="py-1.5 text-end tabular-nums">{fmt(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ locale: string; report: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const { report } = await params;
  if (!RANGE.has(report) && !AS_OF.has(report)) notFound();
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const tu = await getTranslations("ui");
  const def = thisYear();
  const ok = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");
  const from = ok(sp.from) ? sp.from! : def.from;
  const to = ok(sp.to) ? sp.to! : def.to;
  const asOf = ok(sp.asOf) ? sp.asOf! : def.to;
  const data = await load(locale, () => api<Record<string, unknown>>(`/finance/reports/${report}`, { query: RANGE.has(report) ? { from, to } : { asOf } }));
  const fmt = (v: string) => aed(v, locale);
  let body: React.ReactNode = null;
  if (report === "profit-loss") {
    const d = data as { income: Line[]; expenses: Line[]; totalIncome: string; costOfSales: string; grossProfitOnGoods: string; totalExpenses: string; netProfit: string };
    body = (
      <>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Kpi label={t("totalIncome")} value={fmt(d.totalIncome)} />
          <Kpi label={t("grossProfit")} value={fmt(d.grossProfitOnGoods)} />
          <Kpi label={t("netProfit")} value={fmt(d.netProfit)} tone={Number(d.netProfit) >= 0 ? "good" : "danger"} />
        </div>
        <Card>
          <Section title={t("income")} lines={d.income} fmt={fmt} />
          <Section title={t("expensesSection")} lines={d.expenses} fmt={fmt} />
        </Card>
      </>
    );
  } else if (report === "balance-sheet") {
    const d = data as { assets: Line[]; liabilities: Line[]; equity: Line[]; totalAssets: string; totalLiabilitiesAndEquity: string; balanced: boolean };
    body = (
      <>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Kpi label={t("totalAssets")} value={fmt(d.totalAssets)} />
          <Kpi label={t("totalLiabilitiesAndEquity")} value={fmt(d.totalLiabilitiesAndEquity)} />
          <Kpi label={t("balanced")} value={d.balanced ? "✓" : "✗"} tone={d.balanced ? "good" : "danger"} />
        </div>
        <Card>
          <Section title={t("assets")} lines={d.assets} fmt={fmt} />
          <Section title={t("liabilities")} lines={d.liabilities} fmt={fmt} />
          <Section title={t("equity")} lines={d.equity} fmt={fmt} />
        </Card>
      </>
    );
  } else if (report === "trial-balance") {
    const d = data as { lines: { code: string; name: string; type: string; debit: string; credit: string }[]; totalDebit: string; totalCredit: string; balanced: boolean };
    body = (
      <Card action={<StatusPill tone={d.balanced ? "good" : "danger"} label={d.balanced ? t("balanced") : t("notBalanced")} />}>
        <DataTable
          rows={d.lines.map((l) => ({ ...l, id: l.code }))}
          columns={[
            { key: "code", render: (l) => <span dir="ltr">{l.code}</span> },
            { key: "name" },
            { key: "type", render: (l) => <EnumText value={l.type} />, wideOnly: true },
            { key: "debit", align: "end", render: (l) => (Number(l.debit) ? fmt(l.debit) : "") },
            { key: "credit", align: "end", render: (l) => (Number(l.credit) ? fmt(l.credit) : "") },
          ]}
        />
        <p className="mt-3 text-end text-sm font-semibold tabular-nums">
          {fmt(d.totalDebit)} · {fmt(d.totalCredit)}
        </p>
      </Card>
    );
  } else if (report === "profit-by-brand") {
    const d = data as { rows: { brand: string; units: number; revenueAed: string; costAed: string; grossProfitAed: string; marginPct: string }[] };
    body = (
      <DataTable
        rows={d.rows.map((r) => ({ ...r, id: r.brand }))}
        columns={[
          { key: "brandId", render: (r) => r.brand },
          { key: "units", align: "end" },
          { key: "revenueAed", align: "end", render: (r) => fmt(r.revenueAed) },
          { key: "costAed", align: "end", render: (r) => fmt(r.costAed) },
          { key: "grossProfitAed", align: "end", render: (r) => <strong>{fmt(r.grossProfitAed)}</strong> },
          { key: "marginPct", align: "end", render: (r) => `${r.marginPct}%` },
        ]}
      />
    );
  } else {
    const d = data as Record<"byChannel" | "byCustomerType" | "byCountry", { key: string; count: number; netAed: string; vatAed: string }[]>;
    const regions = new Intl.DisplayNames([locale], { type: "region" });
    body = (
      <div className="grid gap-4 lg:grid-cols-3">
        {(["byChannel", "byCustomerType", "byCountry"] as const).map((g) => (
          <Card key={g} title={t(g)}>
            <DataTable
              rows={d[g].map((r) => ({ ...r, id: r.key }))}
              columns={[
                { key: "key", label: "group", render: (r) => (g === "byCountry" ? (regions.of(r.key) ?? r.key) : <EnumText value={r.key} />) },
                { key: "count", align: "end" },
                { key: "netAed", align: "end", render: (r) => fmt(r.netAed) },
              ]}
            />
          </Card>
        ))}
      </div>
    );
  }
  return (
    <>
      <BackLink href="/reports" />
      <PageTitle title={t(`report_${report}`)} subtitle={RANGE.has(report) ? `${date(from, locale)} – ${date(to, locale)}` : date(asOf, locale)} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        {RANGE.has(report) ? (
          <>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">{tu("from")}</span>
              <input type="date" name="from" defaultValue={from} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">{tu("to")}</span>
              <input type="date" name="to" defaultValue={to} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
            </label>
          </>
        ) : (
          <label className="block">
            <span className="mb-1 block text-xs text-muted">{t("asOf")}</span>
            <input type="date" name="asOf" defaultValue={asOf} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
          </label>
        )}
        <button className="rounded-md border border-line bg-paper px-3 py-2 text-sm">{tu("show")}</button>
      </form>
      {body}
    </>
  );
}
