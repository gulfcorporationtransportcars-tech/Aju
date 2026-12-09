import { getTranslations } from "next-intl/server";
import { EnumText, NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";
import type { CustomerLabel } from "./types";

const ORDER_STATUSES = ["DRAFT", "PENDING_APPROVAL", "CONFIRMED", "PARTIALLY_DELIVERED", "DELIVERED", "INVOICED", "CANCELLED"];

interface Order {
  id: string;
  number: string;
  channel: string;
  status: string;
  orderDate: string;
  totalAed: string;
  customer: CustomerLabel | null;
  salesperson: { fullName: string } | null;
}

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = ORDER_STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const data = await load(locale, () => api<Page<Order>>("/sales/orders", { query: { ...q, status, customerId: sp.customerId } }));
  return (
    <>
      <PageTitle title={t("sales")} />
      <ModuleNav module="sales" active="orders" />
      <Toolbar base="/sales" query={sp} filters={[{ name: "status", label: tf("status"), options: ORDER_STATUSES.map((v) => ({ value: v, label: te(v) })) }]}>
        <NewButton href="/sales/new" label={t("newOrder")} />
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(o) => `/sales/${o.id}`}
        columns={[
          { key: "number", render: (o) => <span dir="ltr">{o.number}</span> },
          { key: "customerId", render: (o) => o.customer?.companyName ?? "—" },
          { key: "orderDate", render: (o) => date(o.orderDate, locale) },
          { key: "channel", render: (o) => <EnumText value={o.channel} />, wideOnly: true },
          { key: "salespersonId", render: (o) => o.salesperson?.fullName ?? "—", wideOnly: true },
          { key: "totalAed", align: "end", render: (o) => aed(o.totalAed, locale) },
          { key: "status", render: (o) => <Status value={o.status} /> },
        ]}
      />
      <Pager base="/sales" query={sp} {...q} total={data.total} />
    </>
  );
}
