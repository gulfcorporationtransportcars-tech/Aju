import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { warehouses } from "@/lib/options";

interface PODetail {
  id: string;
  number: string;
  status: string;
  orderDate: string;
  expectedOn: string | null;
  currencyCode: string;
  exchangeRate: string;
  subtotal: string;
  vatAmount: string;
  total: string;
  totalAed: string;
  notes: string | null;
  supplierId: string;
  supplier: { id: string; code: string; name: string };
  lines: { id: string; variantId: string; quantity: number; receivedQty: number; unitPrice: string; vatRate: string; lineTotal: string; variant: { sku: string; sizeMl: number | null; product: { nameEn: string; brand: { name: string } } } }[];
  goodsReceipts: { id: string; number: string; receivedOn: string }[];
  supplierBills: { id: string; number: string; supplierRef: string; total: string; status: string }[];
}

export default async function PurchaseOrderPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const po = await loadOr404(locale, () => api<PODetail>(`/purchasing/orders/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "purchasing:manage");
  const receive = hasPermission(me.permissions, "inventory:move") && ["APPROVED", "SENT", "PARTIALLY_RECEIVED"].includes(po.status);
  const cur = (v: string) => (po.currencyCode === "AED" ? aed(v, locale) : `${po.currencyCode} ${Number(v).toFixed(2)}`);
  const label = (l: PODetail["lines"][number]) => `${l.variant.product.brand.name} ${l.variant.product.nameEn}${l.variant.sizeMl ? ` ${l.variant.sizeMl}ml` : ""}`;
  const open = po.lines.filter((l) => l.quantity > l.receivedQty);
  return (
    <>
      <BackLink href="/purchasing" />
      <PageTitle
        title={po.number}
        subtitle={po.supplier.name}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Status value={po.status} />
            {manage && po.status === "DRAFT" && <ActionButton action="poSubmit" id={po.id} />}
            {manage && po.status === "APPROVED" && <ActionButton action="poSend" id={po.id} />}
            {manage && ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT"].includes(po.status) && <ActionButton action="poCancel" id={po.id} />}
          </div>
        }
      />
      {po.status === "PENDING_APPROVAL" && <p className="mb-4 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{t("waitingForManager")}</p>}
      <Card>
        <Details
          columns={4}
          items={[
            ["orderDate", date(po.orderDate, locale)],
            ["expectedOn", po.expectedOn ? date(po.expectedOn, locale) : null],
            ["currencyCode", po.currencyCode],
            ["exchangeRate", po.exchangeRate],
            ["subtotal", cur(po.subtotal)],
            ["vatAmount", cur(po.vatAmount)],
            ["total", cur(po.total)],
            ["totalAed", aed(po.totalAed, locale)],
            ["notes", po.notes],
          ]}
        />
      </Card>
      <Card title={t("lines")} className="mt-4">
        <DataTable
          rows={po.lines}
          columns={[
            { key: "product", render: label },
            { key: "sku", render: (l) => <span dir="ltr">{l.variant.sku}</span>, wideOnly: true },
            { key: "quantity", align: "end" },
            { key: "receivedQty", align: "end" },
            { key: "unitPrice", align: "end", render: (l) => cur(l.unitPrice) },
            { key: "vatRate", align: "end", render: (l) => `${Number(l.vatRate)}%` },
            { key: "lineTotal", align: "end", render: (l) => cur(l.lineTotal) },
          ]}
        />
      </Card>
      {receive && open.length > 0 && (
        <Card title={t("receiveGoods")} subtitle={t("receiveGoodsHelp")} className="mt-4">
          <Form
            form="goodsReceipt"
            id={po.id}
            options={{ warehouses: await warehouses(), poVariants: po.lines.map((l) => ({ value: l.variantId, label: label(l) })) }}
            defaults={{ purchaseOrderId: po.id, supplierId: po.supplierId, exchangeRate: po.exchangeRate, lines: open.map((l) => ({ purchaseOrderLineId: l.id, variantId: l.variantId, quantity: l.quantity - l.receivedQty, unitPrice: l.unitPrice })) }}
            columns={3}
          />
        </Card>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("goodsReceipts")}>
          <DataTable rows={po.goodsReceipts} href={(g) => `/purchasing/receipts/${g.id}`} columns={[{ key: "number" }, { key: "receivedOn", render: (g) => date(g.receivedOn, locale) }]} />
        </Card>
        <Card title={t("bills")} action={manage ? <Link href={`/purchasing/bills?new=1&supplierId=${po.supplierId}&purchaseOrderId=${po.id}`} className="text-xs text-gold-ink hover:underline">+ {t("newBill")}</Link> : undefined}>
          <DataTable rows={po.supplierBills} columns={[{ key: "number" }, { key: "supplierRef" }, { key: "total", align: "end", render: (b) => cur(b.total) }, { key: "status", render: (b) => <Status value={b.status} /> }]} />
        </Card>
      </div>
    </>
  );
}
