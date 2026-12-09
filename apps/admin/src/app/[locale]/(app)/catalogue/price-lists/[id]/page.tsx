import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { loadOr404, staffPage } from "@/lib/me";
import { variants } from "@/lib/options";

interface PriceListDetail {
  id: string;
  name: string;
  tier: string;
  currencyCode: string;
  isApproved: boolean;
  items: { id: string; variantId: string; price: string; minQty: number; variant: { sku: string; sizeMl: number | null; product: { nameEn: string } } }[];
}

export default async function PriceListPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const pl = await loadOr404(locale, () => api<PriceListDetail>(`/catalogue/price-lists/${encodeURIComponent(id)}`));
  const canEdit = hasPermission(me.permissions, "price:manage");
  return (
    <>
      <BackLink href="/catalogue/price-lists" />
      <PageTitle title={pl.name} subtitle={`${pl.tier} · ${pl.currencyCode}`} actions={<Status value={pl.isApproved ? "APPROVED" : "PENDING_APPROVAL"} />} />
      <DataTable
        rows={pl.items}
        columns={[
          { key: "product", render: (i) => `${i.variant.product.nameEn}${i.variant.sizeMl ? ` ${i.variant.sizeMl}ml` : ""}` },
          { key: "sku", render: (i) => <span dir="ltr">{i.variant.sku}</span> },
          { key: "minQty", align: "end" },
          { key: "price", align: "end", render: (i) => `${pl.currencyCode} ${Number(i.price).toFixed(2)}` },
        ]}
      />
      {canEdit && (
        <Card title={t("replacePrices")} subtitle={t("replacePricesHelp")} className="mt-4">
          <Form form="priceListItems" id={pl.id} defaults={{ items: pl.items.map((i) => ({ variantId: i.variantId, price: i.price, minQty: i.minQty })) }} options={{ variants: await variants() }} columns={1} />
        </Card>
      )}
    </>
  );
}
