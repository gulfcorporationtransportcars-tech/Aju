import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { load, staffPage } from "@/lib/me";

export default async function PackagesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const ta = await getTranslations("agency");
  const rows = await load(locale, () => api<{ id: string; key: string; nameEn: string; nameAr: string | null; billingModel: string; priceAed: string; percentOfSpend: string | null; isActive: boolean }[]>("/agency/packages"));
  return (
    <>
      <PageTitle title={t("agency")} subtitle={ta("packagesHelp")} />
      <ModuleNav module="agency" active="packages" />
      <DataTable
        rows={rows}
        columns={[
          { key: "name", render: (p) => (locale === "ar" && p.nameAr ? p.nameAr : p.nameEn) },
          { key: "billingModel", render: (p) => <EnumText value={p.billingModel} /> },
          { key: "priceAed", align: "end", render: (p) => (p.percentOfSpend ? `${Number(p.percentOfSpend)}% · min ${aed(p.priceAed, locale, { decimals: 0 })}` : aed(p.priceAed, locale, { decimals: 0 })) },
          { key: "status", render: (p) => <Status value={p.isActive ? "ACTIVE" : "INACTIVE"} /> },
        ]}
      />
      {hasPermission(me.permissions, "agency:manage") && (
        <Card title={ta("newPackage")} className="mt-4">
          <Form form="packageCreate" defaults={{ billingModel: "MONTHLY_RETAINER" }} columns={3} />
        </Card>
      )}
    </>
  );
}
