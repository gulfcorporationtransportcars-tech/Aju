import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { warehouses } from "@/lib/options";
import type { Page } from "@/lib/types";

const TYPES = ["PURCHASE_RECEIPT", "SALE_DELIVERY", "WEB_ORDER_DELIVERY", "CUSTOMER_RETURN", "SUPPLIER_RETURN", "TRANSFER_OUT", "TRANSFER_IN", "ADJUSTMENT_PLUS", "ADJUSTMENT_MINUS", "DAMAGE", "SAMPLE", "TESTER_USE", "INFLUENCER_GIFT", "STOCK_TAKE", "OPENING"];

interface Movement {
  id: string;
  type: string;
  variantId: string;
  quantity: number;
  unitCostAed: string;
  reason: string | null;
  refType: string | null;
  createdAt: string;
  variant: { sku: string; sizeMl: number | null; product: { nameEn: string; brand: { name: string } } };
  warehouse: { code: string };
  batch: { batchNo: string } | null;
  createdBy: { fullName: string } | null;
}

export default async function MovementsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const type = TYPES.includes(sp.type ?? "") ? sp.type : undefined;
  const [data, w] = await Promise.all([load(locale, () => api<Page<Movement>>("/inventory/movements", { query: { page: q.page, pageSize: 50, type, warehouseId: sp.warehouseId, variantId: sp.variantId } })), warehouses()]);
  return (
    <>
      <PageTitle title={t("inventory")} subtitle={t("movementsHelp")} />
      <ModuleNav module="inventory" active="movements" />
      <Toolbar base="/inventory/movements" query={sp} search={false} filters={[{ name: "type", label: tf("type"), options: TYPES.map((v) => ({ value: v, label: te(v) })) }, { name: "warehouseId", label: tf("warehouseId"), options: w }]} />
      <DataTable
        rows={data.items}
        href={(m) => `/inventory/${m.variantId}`}
        columns={[
          { key: "createdAt", render: (m) => dateTime(m.createdAt, locale) },
          { key: "product", render: (m) => `${m.variant.product.brand.name} ${m.variant.product.nameEn}${m.variant.sizeMl ? ` ${m.variant.sizeMl}ml` : ""}` },
          { key: "type", render: (m) => <EnumText value={m.type} /> },
          { key: "quantity", align: "end", render: (m) => <span className={m.quantity < 0 ? "text-danger" : "text-good"}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</span> },
          { key: "warehouseId", render: (m) => m.warehouse.code },
          { key: "batchNo", render: (m) => m.batch?.batchNo ?? "—", wideOnly: true },
          { key: "by", render: (m) => m.createdBy?.fullName ?? "—", wideOnly: true },
        ]}
      />
      <Pager base="/inventory/movements" query={sp} page={q.page} pageSize={50} total={data.total} />
    </>
  );
}
