import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, staffPage } from "@/lib/me";

interface PriceList {
  id: string;
  name: string;
  tier: string;
  currencyCode: string;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
  isApproved: boolean;
  _count: { items: number; customers: number };
}

export default async function PriceListsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const rows = await load(locale, () => api<PriceList[]>("/catalogue/price-lists"));
  return (
    <>
      <PageTitle title={t("catalogue")} subtitle={t("priceListsHelp")} />
      <ModuleNav module="catalogue" active="priceLists" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <DataTable
          rows={rows}
          href={(p) => `/catalogue/price-lists/${p.id}`}
          columns={[
            { key: "name" },
            { key: "tier" },
            { key: "currencyCode" },
            { key: "validity", render: (p) => [p.validFrom && date(p.validFrom, locale), p.validTo && date(p.validTo, locale)].filter(Boolean).join(" – ") || "—" },
            { key: "items", align: "end", render: (p) => p._count.items },
            { key: "customers", align: "end", render: (p) => p._count.customers },
            { key: "status", render: (p) => <Status value={p.isApproved ? "APPROVED" : "PENDING_APPROVAL"} /> },
          ]}
        />
        {hasPermission(me.permissions, "price:manage") && (
          <Card title={t("newPriceList")}>
            <Form form="priceListCreate" defaults={{ currencyCode: "AED" }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
