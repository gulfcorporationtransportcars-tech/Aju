import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";
import type { CustomerLabel } from "../types";

const STATUSES = ["ISSUED", "PARTIALLY_PAID", "PAID", "VOID"];

interface Invoice {
  id: string;
  number: string;
  type: string;
  status: string;
  issueDate: string;
  dueDate: string | null;
  totalAed: string;
  balance: string;
  isOverdue: boolean;
  currencyCode: string;
  customer: CustomerLabel | null;
}

export default async function InvoicesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const overdue = sp.overdue === "true" ? "true" : undefined;
  const data = await load(locale, () => api<Page<Invoice>>("/sales/invoices", { query: { ...q, status, overdue, customerId: sp.customerId } }));
  return (
    <>
      <PageTitle title={t("sales")} />
      <ModuleNav module="sales" active="invoices" />
      <Toolbar base="/sales/invoices" query={sp} filters={[{ name: "status", label: tf("status"), options: STATUSES.map((v) => ({ value: v, label: te(v) })) }, { name: "overdue", label: tf("overdue"), options: [{ value: "true", label: te("YES") }] }]} />
      <DataTable
        rows={data.items}
        href={(i) => `/sales/invoices/${i.id}`}
        columns={[
          { key: "number", render: (i) => <span dir="ltr">{i.number}</span> },
          { key: "customerId", render: (i) => i.customer?.companyName ?? "—" },
          { key: "type", render: (i) => <EnumText value={i.type} />, wideOnly: true },
          { key: "issueDate", render: (i) => date(i.issueDate, locale) },
          { key: "dueDate", render: (i) => (i.dueDate ? date(i.dueDate, locale) : "—") },
          { key: "totalAed", align: "end", render: (i) => aed(i.totalAed, locale) },
          { key: "balance", align: "end", render: (i) => (Number(i.balance) > 0 ? `${i.currencyCode} ${i.balance}` : "—") },
          { key: "status", render: (i) => (i.isOverdue ? <StatusPill tone="danger" label={te("OVERDUE")} /> : <Status value={i.status} />) },
        ]}
      />
      <Pager base="/sales/invoices" query={sp} {...q} total={data.total} />
    </>
  );
}
