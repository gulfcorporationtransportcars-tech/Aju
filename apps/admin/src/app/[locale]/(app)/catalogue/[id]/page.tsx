import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { brands, families } from "@/lib/options";
import type { Product } from "../types";

export default async function ProductPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const p = await loadOr404(locale, () => api<Product>(`/catalogue/products/${encodeURIComponent(id)}`));
  const canEdit = hasPermission(me.permissions, "catalogue:manage");
  const seesCost = hasPermission(me.permissions, "price:read_cost");
  const [b, f] = canEdit ? await Promise.all([brands(), families()]) : [[], []];
  const money = (v: string | null | undefined) => (v && Number(v) > 0 ? aed(v, locale) : "—");
  return (
    <>
      <BackLink href="/catalogue" />
      <PageTitle title={`${p.brand.name} ${p.nameEn}`} subtitle={[p.nameAr, p.concentration].filter(Boolean).join(" · ")} actions={<Status value={p.isActive ? "ACTIVE" : "INACTIVE"} />} />
      <Card title={t("productDetails")}>
        <Details
          columns={4}
          items={[
            ["kind", <EnumText key="k" value={p.kind} />],
            ["gender", <EnumText key="g" value={p.gender} />],
            ["fragranceFamilyId", p.fragranceFamily?.nameEn ?? null],
            ["launchYear", p.launchYear],
            ["perfumer", p.perfumer],
            ["isPublishedOnline", p.isPublishedOnline ? "✓" : "—"],
            ["isPublishedB2b", p.isPublishedB2b ? "✓" : "—"],
          ]}
        />
      </Card>
      <Card title={t("sizesAndPrices")} className="mt-4">
        <DataTable
          rows={p.variants}
          columns={[
            { key: "sku", render: (v) => <span dir="ltr">{v.sku}</span> },
            { key: "sizeMl", render: (v) => (v.sizeMl ? `${v.sizeMl} ml` : "—") },
            { key: "packType", render: (v) => <EnumText value={v.packType} /> },
            ...(seesCost ? [{ key: "costAed", align: "end" as const, render: (v: Product["variants"][number]) => money(v.costAed) }] : []),
            { key: "wholesaleAAed", align: "end", render: (v) => money(v.wholesaleAAed) },
            { key: "wholesaleBAed", align: "end", render: (v) => money(v.wholesaleBAed), wideOnly: true },
            { key: "wholesaleCAed", align: "end", render: (v) => money(v.wholesaleCAed), wideOnly: true },
            { key: "retailPriceAed", align: "end", render: (v) => money(v.retailPriceAed) },
            { key: "minSellingPriceAed", align: "end", render: (v) => money(v.minSellingPriceAed) },
            {
              key: "stock",
              render: (v) => (
                <Link href={`/inventory/${v.id}`} className="text-gold-ink underline-offset-4 hover:underline">
                  {t("stock")}
                </Link>
              ),
            },
          ]}
        />
      </Card>
      {canEdit && (
        <>
          <div className="mt-4 space-y-2">
            {p.variants.map((v) => (
              <details key={v.id} className="rounded-lg border border-line bg-paper p-4">
                <summary className="cursor-pointer text-sm font-medium">
                  {t("editSize")}: <span dir="ltr">{v.sku}</span>
                </summary>
                <div className="mt-4">
                  <Form form="variantEdit" id={v.id} defaults={v as unknown as Record<string, unknown>} columns={3} />
                </div>
              </details>
            ))}
            <details className="rounded-lg border border-dashed border-line bg-paper p-4">
              <summary className="cursor-pointer text-sm font-medium">+ {t("addSize")}</summary>
              <div className="mt-4">
                <Form form="variantAdd" id={p.id} defaults={{ packType: "RETAIL_BOX", isActive: true }} columns={3} />
              </div>
            </details>
          </div>
          <Card title={t("editProduct")} className="mt-4">
            <Form form="productEdit" id={p.id} defaults={p as unknown as Record<string, unknown>} options={{ brands: b, families: f }} columns={3} />
          </Card>
        </>
      )}
    </>
  );
}
