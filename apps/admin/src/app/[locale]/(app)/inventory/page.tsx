import { getTranslations } from "next-intl/server";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { number } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { brands, warehouses } from "@/lib/options";
import type { Page } from "@/lib/types";

interface StockRow {
  id: string;
  sku: string;
  sizeMl: number | null;
  reorderLevel: number;
  product: { nameEn: string; brand: { name: string } };
  onHand: number;
  reserved: number;
  available: number;
  isLow: boolean;
}

export default async function StockPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const lowStock = sp.lowStock === "1" || sp.lowStock === "true" ? "true" : undefined;
  const [data, w, b] = await Promise.all([load(locale, () => api<Page<StockRow>>("/inventory/stock", { query: { ...q, warehouseId: sp.warehouseId, brandId: sp.brandId, lowStock } })), warehouses(), brands()]);
  return (
    <>
      <PageTitle title={t("inventory")} />
      <ModuleNav module="inventory" active="stock" />
      <Toolbar
        base="/inventory"
        query={sp}
        filters={[
          { name: "warehouseId", label: tf("warehouseId"), options: w },
          { name: "brandId", label: tf("brandId"), options: b },
          { name: "lowStock", label: tf("lowStock"), options: [{ value: "true", label: te("YES") }] },
        ]}
      />
      <DataTable
        rows={data.items}
        href={(r) => `/inventory/${r.id}`}
        columns={[
          { key: "product", render: (r) => `${r.product.brand.name} ${r.product.nameEn}${r.sizeMl ? ` ${r.sizeMl}ml` : ""}` },
          { key: "sku", render: (r) => <span dir="ltr">{r.sku}</span>, wideOnly: true },
          { key: "onHand", align: "end", render: (r) => number(r.onHand, locale) },
          { key: "reserved", align: "end", render: (r) => number(r.reserved, locale) },
          { key: "available", align: "end", render: (r) => <strong>{number(r.available, locale)}</strong> },
          { key: "reorderLevel", align: "end", render: (r) => (r.reorderLevel ? number(r.reorderLevel, locale) : "—") },
          { key: "status", render: (r) => (r.isLow ? <StatusPill tone="warning" label={tf("lowStock")} /> : "") },
        ]}
      />
      <Pager base="/inventory" query={sp} {...q} total={data.total} />
    </>
  );
}
