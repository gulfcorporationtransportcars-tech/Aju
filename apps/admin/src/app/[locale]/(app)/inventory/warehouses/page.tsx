import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { load, staffPage } from "@/lib/me";

export default async function WarehousesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const rows = await load(locale, () => api<{ id: string; code: string; name: string; type: string; emirate: string | null; address: string | null; isActive: boolean }[]>("/inventory/warehouses"));
  return (
    <>
      <PageTitle title={t("inventory")} />
      <ModuleNav module="inventory" active="warehouses" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <DataTable
          rows={rows}
          columns={[
            { key: "code", render: (w) => <span dir="ltr">{w.code}</span> },
            { key: "name" },
            { key: "type", render: (w) => <EnumText value={w.type} /> },
            { key: "emirate", render: (w) => w.emirate ?? "—" },
            { key: "status", render: (w) => <Status value={w.isActive ? "ACTIVE" : "INACTIVE"} /> },
          ]}
        />
        {hasPermission(me.permissions, "warehouse:manage") && (
          <Card title={t("newWarehouse")}>
            <Form form="warehouseCreate" defaults={{ type: "OWN", emirate: "Dubai" }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
