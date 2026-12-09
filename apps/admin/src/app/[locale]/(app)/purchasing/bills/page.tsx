import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { billAccounts, purchaseOrders, suppliers } from "@/lib/options";
import type { Page } from "@/lib/types";

const BILL_STATUSES = ["UNPAID", "PARTIALLY_PAID", "PAID", "CANCELLED"];

interface Bill {
  id: string;
  number: string;
  supplierRef: string;
  billDate: string;
  dueDate: string | null;
  currencyCode: string;
  total: string;
  totalAed: string;
  amountPaid: string;
  status: string;
  supplier: { name: string };
}

export default async function BillsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = BILL_STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const canEdit = hasPermission(me.permissions, "purchasing:manage");
  const [data, s, po, accts] = await Promise.all([
    load(locale, () => api<Page<Bill>>("/purchasing/bills", { query: { page: q.page, pageSize: q.pageSize, status, supplierId: sp.supplierId } })),
    canEdit ? suppliers() : [],
    canEdit ? purchaseOrders() : [],
    canEdit ? billAccounts() : [],
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageTitle title={t("purchasing")} subtitle={t("billsHelp")} />
      <ModuleNav module="purchasing" active="bills" />
      <Toolbar base="/purchasing/bills" query={sp} search={false} filters={[{ name: "status", label: tf("status"), options: BILL_STATUSES.map((v) => ({ value: v, label: te(v) })) }]} />
      <DataTable
        rows={data.items}
        columns={[
          { key: "number", render: (b) => <span dir="ltr">{b.number}</span> },
          { key: "supplierId", render: (b) => b.supplier.name },
          { key: "supplierRef", render: (b) => <span dir="ltr">{b.supplierRef}</span> },
          { key: "billDate", render: (b) => date(b.billDate, locale), wideOnly: true },
          { key: "dueDate", render: (b) => (b.dueDate ? date(b.dueDate, locale) : "—") },
          { key: "totalAed", align: "end", render: (b) => aed(b.totalAed, locale) },
          { key: "status", render: (b) => <Status value={b.status} /> },
        ]}
      />
      <Pager base="/purchasing/bills" query={sp} {...q} total={data.total} />
      {canEdit && (
        <Card title={t("newBill")} subtitle={t("newBillHelp")} className="mt-4">
          <Form form="billCreate" options={{ suppliers: s, purchaseOrders: po, billAccounts: accts }} defaults={{ supplierId: sp.supplierId, purchaseOrderId: sp.purchaseOrderId, billDate: today, currencyCode: "AED", exchangeRate: "1", vatAmount: "0", debitAccount: "2050" }} columns={3} />
        </Card>
      )}
    </>
  );
}
