import { getTranslations } from "next-intl/server";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";

type Bucket = "current" | "1-30" | "31-60" | "61-90" | "90+";
const BUCKETS: Bucket[] = ["current", "1-30", "31-60", "61-90", "90+"];
interface Aged {
  asOf: string;
  rows: ({ id: string; code: string; companyName: string; total: string; documents: string[] } & Record<Bucket, string>)[];
  totals: Record<Bucket, string>;
  grandTotal: string;
}

/** Who owes LUXORA (or whom LUXORA owes), by how late. */
export default async function ReceivablesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const payables = sp.side === "payables";
  const data = await load(locale, () => api<Aged>(`/finance/reports/${payables ? "aged-payables" : "aged-receivables"}`));
  const late = Number(data.totals["1-30"]) + Number(data.totals["31-60"]) + Number(data.totals["61-90"]) + Number(data.totals["90+"]);
  return (
    <>
      <PageTitle title={t("finance")} subtitle={t("agedHelp", { date: date(data.asOf, locale) })} />
      <ModuleNav module="finance" active="receivables" />
      <form className="mb-4 flex gap-1 text-sm">
        <button name="side" value="receivables" className={`rounded-md px-3 py-1.5 ${!payables ? "bg-noir text-gold" : "border border-line bg-paper"}`}>
          {t("customersOwe")}
        </button>
        <button name="side" value="payables" className={`rounded-md px-3 py-1.5 ${payables ? "bg-noir text-gold" : "border border-line bg-paper"}`}>
          {t("weOweSuppliers")}
        </button>
      </form>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label={t("totalOpen")} value={aed(data.grandTotal, locale)} />
        <Kpi label={t("notDueYet")} value={aed(data.totals.current, locale)} tone="good" />
        <Kpi label={t("late")} value={aed(late, locale)} tone={late > 0 ? "danger" : "good"} note={Number(data.totals["90+"]) > 0 ? `90+: ${aed(data.totals["90+"], locale)}` : undefined} />
      </div>
      <Card>
        <DataTable
          rows={data.rows}
          href={(r) => (payables ? null : `/crm/${r.id}`)}
          columns={[
            { key: "companyName" },
            ...BUCKETS.map((b) => ({ key: b, label: `bucket_${b}`, align: "end" as const, render: (r: Aged["rows"][number]) => (Number(r[b]) ? aed(r[b], locale, { decimals: 0 }) : "—") })),
            { key: "total", align: "end", render: (r) => <strong>{aed(r.total, locale, { decimals: 0 })}</strong> },
          ]}
        />
      </Card>
    </>
  );
}
