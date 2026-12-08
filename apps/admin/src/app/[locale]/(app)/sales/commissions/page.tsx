import { getTranslations } from "next-intl/server";
import { Status } from "@/components/detail";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Kpi, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";

interface Commissions {
  items: { id: string; ratePct: string; baseAmount: string; amount: string; status: string; period: string; user: { fullName: string }; salesOrder: { number: string } }[];
  totalAed: string;
}

export default async function CommissionsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const tu = await getTranslations("ui");
  const period = /^\d{4}-\d{2}$/.test(sp.period ?? "") ? sp.period : undefined;
  const data = await load(locale, () => api<Commissions>("/sales/commissions", { query: { period } }));
  return (
    <>
      <PageTitle title={t("sales")} subtitle={t("commissionsHelp")} />
      <ModuleNav module="sales" active="commissions" />
      <form className="mb-4 flex items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{t("month")}</span>
          <input type="month" name="period" defaultValue={period} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
        </label>
        <button className="rounded-md border border-line bg-paper px-3 py-2 text-sm">{tu("show")}</button>
      </form>
      <div className="mb-4 max-w-xs">
        <Kpi label={t("commissions")} value={aed(data.totalAed, locale)} />
      </div>
      <DataTable
        rows={data.items}
        columns={[
          { key: "salespersonId", render: (c) => c.user.fullName },
          { key: "number", render: (c) => c.salesOrder.number },
          { key: "period" },
          { key: "baseAmount", align: "end", render: (c) => aed(c.baseAmount, locale) },
          { key: "commissionPct", align: "end", render: (c) => `${Number(c.ratePct)}%` },
          { key: "amount", align: "end", render: (c) => aed(c.amount, locale) },
          { key: "status", render: (c) => <Status value={c.status} /> },
        ]}
      />
    </>
  );
}
