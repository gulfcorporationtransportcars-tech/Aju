import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText } from "@/components/detail";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";

interface Receipt {
  id: string;
  number: string;
  purchaseOrderId: string | null;
  receivedOn: string;
  notes: string | null;
  supplier: { name: string };
  warehouse: { code: string; name: string };
  purchaseOrder: { number: string } | null;
  lines: { id: string; variantId: string; batchNo: string; expiresOn: string | null; quantity: number; unitPriceAed: string; landedUnitCost: string }[];
  landedCosts: { id: string; type: string; amountAed: string; method: string; reference: string | null }[];
}

export default async function ReceiptPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const r = await loadOr404(locale, () => api<Receipt>(`/purchasing/receipts/${encodeURIComponent(id)}`));
  return (
    <>
      <BackLink href={r.purchaseOrderId ? `/purchasing/${r.purchaseOrderId}` : "/purchasing"} />
      <PageTitle title={`${t("goodsReceipt")} ${r.number}`} subtitle={r.supplier.name} />
      <Card>
        <Details items={[["receivedOn", date(r.receivedOn, locale)], ["warehouseId", `${r.warehouse.code} · ${r.warehouse.name}`], ["purchaseOrderId", r.purchaseOrder?.number ?? null], ["notes", r.notes]]} />
      </Card>
      <Card title={t("lines")} subtitle={t("landedCostHelp")} className="mt-4">
        <DataTable
          rows={r.lines}
          href={(l) => `/inventory/${l.variantId}`}
          columns={[
            { key: "batchNo", render: (l) => <span dir="ltr">{l.batchNo}</span> },
            { key: "expiresOn", render: (l) => (l.expiresOn ? date(l.expiresOn, locale) : "—") },
            { key: "quantity", align: "end" },
            { key: "unitPriceAed", align: "end", render: (l) => aed(l.unitPriceAed, locale) },
            { key: "landedUnitCost", align: "end", render: (l) => <strong>{aed(l.landedUnitCost, locale)}</strong> },
          ]}
        />
      </Card>
      {r.landedCosts.length > 0 && (
        <Card title={t("landedCosts")} className="mt-4">
          <DataTable rows={r.landedCosts} columns={[{ key: "type", render: (c) => <EnumText value={c.type} /> }, { key: "method", render: (c) => <EnumText value={c.method} /> }, { key: "reference", render: (c) => c.reference ?? "—" }, { key: "amountAed", align: "end", render: (c) => aed(c.amountAed, locale) }]} />
        </Card>
      )}
    </>
  );
}
