import { getTranslations } from "next-intl/server";
import { NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";
import type { CustomerLabel } from "../types";

const STATUSES = ["DRAFT", "PENDING_APPROVAL", "SENT", "ACCEPTED", "CONVERTED"];

interface Quotation {
  id: string;
  number: string;
  status: string;
  issueDate: string;
  validUntil: string | null;
  currencyCode: string;
  total: string;
  customer: CustomerLabel;
}

export default async function QuotationsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const data = await load(locale, () => api<Page<Quotation>>("/sales/quotations", { query: { ...q, status } }));
  return (
    <>
      <PageTitle title={t("sales")} />
      <ModuleNav module="sales" active="quotations" />
      <Toolbar base="/sales/quotations" query={sp} filters={[{ name: "status", label: tf("status"), options: STATUSES.map((v) => ({ value: v, label: te(v) })) }]}>
        <NewButton href="/sales/quotations/new" label={t("newQuotation")} />
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(x) => `/sales/quotations/${x.id}`}
        columns={[
          { key: "number", render: (x) => <span dir="ltr">{x.number}</span> },
          { key: "customerId", render: (x) => x.customer.companyName },
          { key: "issueDate", render: (x) => date(x.issueDate, locale) },
          { key: "validUntil", render: (x) => (x.validUntil ? date(x.validUntil, locale) : "—"), wideOnly: true },
          { key: "total", align: "end", render: (x) => aed(x.total, locale) },
          { key: "status", render: (x) => <Status value={x.status} /> },
        ]}
      />
      <Pager base="/sales/quotations" query={sp} {...q} total={data.total} />
    </>
  );
}
