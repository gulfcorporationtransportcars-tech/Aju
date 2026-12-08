import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, NewButton } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface Payment {
  id: string;
  number: string;
  direction: string;
  method: string;
  date: string;
  amount: string;
  currencyCode: string;
  amountAed: string;
  reference: string | null;
  customer: { companyName: string } | null;
  supplier: { name: string } | null;
  allocations: { amount: string }[];
}

export default async function PaymentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const direction = sp.direction === "RECEIVED" || sp.direction === "MADE" ? sp.direction : undefined;
  const data = await load(locale, () => api<Page<Payment>>("/finance/payments", { query: { page: q.page, pageSize: q.pageSize, direction } }));
  const manage = hasPermission(me.permissions, "finance:manage");
  return (
    <>
      <PageTitle title={t("finance")} />
      <ModuleNav module="finance" active="payments" />
      <Toolbar base="/finance" query={sp} search={false} filters={[{ name: "direction", label: tf("direction"), options: ["RECEIVED", "MADE"].map((v) => ({ value: v, label: te(v) })) }]}>
        {manage && (
          <>
            <NewButton href="/finance/new?type=receive" label={t("receivePayment")} />
            <NewButton href="/finance/new?type=pay" label={t("paySupplier")} />
          </>
        )}
      </Toolbar>
      <DataTable
        rows={data.items}
        columns={[
          { key: "number", render: (p) => <span dir="ltr">{p.number}</span> },
          { key: "date", render: (p) => date(p.date, locale) },
          { key: "party", render: (p) => p.customer?.companyName ?? p.supplier?.name ?? "—" },
          { key: "direction", render: (p) => <span className={p.direction === "RECEIVED" ? "text-good" : "text-danger"}>{p.direction === "RECEIVED" ? "↓" : "↑"} {te(p.direction)}</span> },
          { key: "method", render: (p) => <EnumText value={p.method} />, wideOnly: true },
          { key: "reference", render: (p) => p.reference ?? "—", wideOnly: true },
          { key: "amountAed", align: "end", render: (p) => aed(p.amountAed, locale) },
          { key: "unallocated", align: "end", render: (p) => { const left = Number(p.amount) - p.allocations.reduce((a, x) => a + Number(x.amount), 0); return left > 0.004 ? `${p.currencyCode} ${left.toFixed(2)}` : "—"; }, wideOnly: true },
        ]}
      />
      <Pager base="/finance" query={sp} {...q} total={data.total} />
    </>
  );
}
