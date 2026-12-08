import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { load, staffPage, type SearchParams } from "@/lib/me";

interface Brand {
  id: string;
  name: string;
  category: string;
  originCountryCode: string | null;
  isActive: boolean;
  adLogoPermission: boolean;
  adPermissionNote: string | null;
  website: string | null;
  logoUrl: string | null;
  descriptionEn: string | null;
  descriptionAr: string | null;
  _count: { products: number };
}

export default async function BrandsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const te = await getTranslations("e");
  const rows = await load(locale, () => api<Brand[]>("/catalogue/brands", { query: { q: sp.q } }));
  const canEdit = hasPermission(me.permissions, "catalogue:manage");
  const regions = new Intl.DisplayNames([locale], { type: "region" });
  return (
    <>
      <PageTitle title={t("catalogue")} />
      <ModuleNav module="catalogue" active="brands" />
      <Toolbar base="/catalogue/brands" query={sp} />
      <DataTable
        rows={rows}
        columns={[
          { key: "name" },
          { key: "category", render: (b) => <EnumText value={b.category} /> },
          { key: "originCountryCode", render: (b) => (b.originCountryCode ? (regions.of(b.originCountryCode) ?? b.originCountryCode) : "—") },
          { key: "products", align: "end", render: (b) => b._count.products },
          { key: "adLogoPermission", render: (b) => <StatusPill tone={b.adLogoPermission ? "good" : "warning"} label={b.adLogoPermission ? te("YES") : te("NO")} /> },
          { key: "status", render: (b) => <Status value={b.isActive ? "ACTIVE" : "INACTIVE"} /> },
        ]}
      />
      {canEdit && (
        <div className="mt-4 space-y-2">
          {rows.map((b) => (
            <details key={b.id} className="rounded-lg border border-line bg-paper p-4">
              <summary className="cursor-pointer text-sm font-medium">
                {t("editBrand")}: {b.name}
              </summary>
              <div className="mt-4">
                <Form form="brandEdit" id={b.id} defaults={b as unknown as Record<string, unknown>} columns={3} />
              </div>
            </details>
          ))}
          <Card title={t("newBrand")} className="mt-4">
            <Form form="brandCreate" defaults={{ isActive: true }} columns={3} />
          </Card>
        </div>
      )}
    </>
  );
}
