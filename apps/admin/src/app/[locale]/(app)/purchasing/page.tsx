import { getTranslations } from "next-intl/server";
import { NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { suppliers } from "@/lib/options";
import type { Page } from "@/lib/types";

const PO_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED"];

interface PO {
  id: string;
  number: string;
  status: string;
  orderDate: string;
  expectedOn: string | null;
  currencyCode: string;
  total: string;
  totalAed: string;
  supplier: { name: string };
}

export default async function PurchaseOrdersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = PO_STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const [data, s] = await Promise.all([load(locale, () => api<Page<PO>>("/purchasing/orders", { query: { ...q, status, supplierId: sp.supplierId } })), suppliers()]);
  return (
    <>
      <PageTitle title={t("purchasing")} />
      <ModuleNav module="purchasing" active="purchaseOrders" />
      <Toolbar base="/purchasing" query={sp} filters={[{ name: "status", label: tf("status"), options: PO_STATUSES.map((v) => ({ value: v, label: te(v) })) }, { name: "supplierId", label: tf("supplierId"), options: s }]}>
        <NewButton href="/purchasing/new" label={t("newPurchaseOrder")} />
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(p) => `/purchasing/${p.id}`}
        columns={[
          { key: "number", render: (p) => <span dir="ltr">{p.number}</span> },
          { key: "supplierId", render: (p) => p.supplier.name },
          { key: "orderDate", render: (p) => date(p.orderDate, locale) },
          { key: "expectedOn", render: (p) => (p.expectedOn ? date(p.expectedOn, locale) : "—"), wideOnly: true },
          { key: "total", align: "end", render: (p) => (p.currencyCode === "AED" ? aed(p.total, locale) : `${p.currencyCode} ${Number(p.total).toFixed(2)}`) },
          { key: "totalAed", align: "end", render: (p) => aed(p.totalAed, locale), wideOnly: true },
          { key: "status", render: (p) => <Status value={p.status} /> },
        ]}
      />
      <Pager base="/purchasing" query={sp} {...q} total={data.total} />
    </>
  );
}
