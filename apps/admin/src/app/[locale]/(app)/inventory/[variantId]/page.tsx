import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, EnumText } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { date, dateTime, number } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { warehouses } from "@/lib/options";
import type { Page } from "@/lib/types";

interface StockDetail {
  variant: { id: string; sku: string; sizeMl: number | null; packType: string; reorderLevel: number; product: { nameEn: string; brand: { name: string } } };
  onHand: number;
  reserved: number;
  levels: { id: string; warehouseId: string; batchId: string; onHand: number; reserved: number; available: number; warehouse: { code: string; name: string }; batch: { batchNo: string; expiresOn: string | null; authenticityVerified: boolean } }[];
}
interface Movement {
  id: string;
  type: string;
  quantity: number;
  reason: string | null;
  refType: string | null;
  createdAt: string;
  warehouse: { code: string };
  batch: { batchNo: string } | null;
  createdBy: { fullName: string } | null;
}

export default async function VariantStockPage({ params }: { params: Promise<{ locale: string; variantId: string }> }) {
  const { locale, me } = await staffPage(params);
  const { variantId } = await params;
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const [s, moves] = await Promise.all([
    loadOr404(locale, () => api<StockDetail>(`/inventory/stock/${encodeURIComponent(variantId)}`)),
    loadOr404(locale, () => api<Page<Movement>>("/inventory/movements", { query: { variantId, pageSize: 30 } })),
  ]);
  const v = s.variant;
  const batches = [...new Map(s.levels.map((l) => [l.batchId, { value: l.batchId, label: `${l.batch.batchNo}${l.batch.expiresOn ? ` · ${date(l.batch.expiresOn, locale)}` : ""}` }])).values()];
  const canAdjust = hasPermission(me.permissions, "inventory:adjust");
  const canMove = hasPermission(me.permissions, "inventory:move");
  const w = canAdjust || canMove ? await warehouses() : [];
  return (
    <>
      <BackLink href="/inventory" />
      <PageTitle title={`${v.product.brand.name} ${v.product.nameEn}${v.sizeMl ? ` ${v.sizeMl}ml` : ""}`} subtitle={v.sku} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label={tf("onHand")} value={number(s.onHand, locale)} />
        <Kpi label={tf("reserved")} value={number(s.reserved, locale)} />
        <Kpi label={tf("available")} value={number(s.onHand - s.reserved, locale)} tone={v.reorderLevel && s.onHand - s.reserved <= v.reorderLevel ? "warning" : "good"} note={v.reorderLevel ? `${tf("reorderLevel")}: ${v.reorderLevel}` : undefined} />
      </div>
      <Card title={t("byBatch")} subtitle={t("byBatchHelp")}>
        <DataTable
          rows={s.levels}
          columns={[
            { key: "batchNo", render: (l) => <span dir="ltr">{l.batch.batchNo}</span> },
            { key: "warehouseId", render: (l) => `${l.warehouse.code} · ${l.warehouse.name}` },
            { key: "expiresOn", render: (l) => (l.batch.expiresOn ? date(l.batch.expiresOn, locale) : "—") },
            { key: "onHand", align: "end" },
            { key: "reserved", align: "end" },
            { key: "available", align: "end" },
            { key: "authenticity", render: (l) => <StatusPill tone={l.batch.authenticityVerified ? "good" : "warning"} label={l.batch.authenticityVerified ? tf("verified") : tf("noSupplierInvoice")} /> },
          ]}
        />
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {canAdjust && (
          <Card title={t("adjustStock")} subtitle={t("adjustStockHelp")}>
            <Form form="stockAdjust" defaults={{ variantId: v.id }} options={{ batches, warehouses: w }} />
          </Card>
        )}
        {canMove && (
          <Card title={t("transferStock")}>
            <Form form="stockTransfer" defaults={{ variantId: v.id }} options={{ batches, warehouses: w }} />
          </Card>
        )}
      </div>
      <Card title={t("movements")} className="mt-4" action={<Link href={`/inventory/movements?variantId=${v.id}`} className="text-xs text-gold-ink hover:underline">{t("movements")}</Link>}>
        <DataTable
          rows={moves.items}
          columns={[
            { key: "createdAt", render: (m) => dateTime(m.createdAt, locale) },
            { key: "type", render: (m) => <EnumText value={m.type} /> },
            { key: "quantity", align: "end", render: (m) => <span className={m.quantity < 0 ? "text-danger" : "text-good"}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</span> },
            { key: "warehouseId", render: (m) => m.warehouse.code },
            { key: "batchNo", render: (m) => m.batch?.batchNo ?? "—" },
            { key: "reason", render: (m) => m.reason ?? m.refType ?? "—", wideOnly: true },
            { key: "by", render: (m) => m.createdBy?.fullName ?? "—", wideOnly: true },
          ]}
        />
      </Card>
    </>
  );
}
