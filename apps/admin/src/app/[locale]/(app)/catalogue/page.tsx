import { getTranslations } from "next-intl/server";
import { EnumText, NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { brands } from "@/lib/options";
import type { Page } from "@/lib/types";
import type { Product } from "./types";

export default async function ProductsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const [data, brandOptions] = await Promise.all([load(locale, () => api<Page<Product>>("/catalogue/products", { query: { ...q, brandId: sp.brandId, kind: sp.kind, active: sp.active } })), brands()]);
  const priceRange = (p: Product) => {
    const prices = p.variants.map((v) => Number(v.wholesaleAAed)).filter((n) => n > 0);
    if (!prices.length) return "—";
    const [lo, hi] = [Math.min(...prices), Math.max(...prices)];
    return lo === hi ? aed(lo, locale, { decimals: 0 }) : `${aed(lo, locale, { decimals: 0 })} – ${aed(hi, locale, { decimals: 0 })}`;
  };
  return (
    <>
      <PageTitle title={t("catalogue")} />
      <ModuleNav module="catalogue" active="products" />
      <Toolbar
        base="/catalogue"
        query={sp}
        filters={[
          { name: "brandId", label: tf("brandId"), options: brandOptions },
          { name: "kind", label: tf("kind"), options: ["FRAGRANCE", "COSMETIC", "SKINCARE", "SOAP", "ACCESSORY", "GIFT_SET", "WATCH", "JEWELLERY"].map((v) => ({ value: v, label: te(v) })) },
          { name: "active", label: tf("isActive"), options: [{ value: "true", label: te("ACTIVE") }, { value: "false", label: te("INACTIVE") }] },
        ]}
      >
        <NewButton href="/catalogue/new" label={t("newProduct")} />
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(p) => `/catalogue/${p.id}`}
        columns={[
          { key: "product", render: (p) => `${p.nameEn}${p.concentration ? ` ${p.concentration}` : ""}` },
          { key: "brandId", render: (p) => p.brand.name },
          { key: "kind", render: (p) => <EnumText value={p.kind} />, wideOnly: true },
          { key: "sizes", render: (p) => p.variants.map((v) => (v.sizeMl ? `${v.sizeMl}ml` : v.sku)).join(", ") },
          { key: "wholesaleAAed", align: "end", render: priceRange },
          { key: "status", render: (p) => <Status value={p.isActive ? "ACTIVE" : "INACTIVE"} /> },
        ]}
      />
      <Pager base="/catalogue" query={sp} {...q} total={data.total} />
    </>
  );
}
