import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface Supplier {
  id: string;
  code: string;
  name: string;
  countryCode: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  currencyCode: string;
  paymentTermsDays: number;
  isActive: boolean;
}

export default async function SuppliersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tc = await getTranslations("common");
  const data = await load(locale, () => api<Page<Supplier>>("/purchasing/suppliers", { query: q }));
  const canEdit = hasPermission(me.permissions, "purchasing:manage");
  return (
    <>
      <PageTitle title={t("purchasing")} />
      <ModuleNav module="purchasing" active="suppliers" />
      <Toolbar base="/purchasing/suppliers" query={sp} />
      <DataTable
        rows={data.items}
        columns={[
          { key: "name" },
          { key: "code", render: (s) => <span dir="ltr">{s.code}</span> },
          { key: "countryCode", render: (s) => s.countryCode ?? "—" },
          { key: "contactName", render: (s) => [s.contactName, s.phone].filter(Boolean).join(" · ") || "—", wideOnly: true },
          { key: "currencyCode" },
          { key: "paymentTermsDays", render: (s) => tc("days", { count: s.paymentTermsDays }) },
          { key: "status", render: (s) => <Status value={s.isActive ? "ACTIVE" : "INACTIVE"} /> },
        ]}
      />
      <Pager base="/purchasing/suppliers" query={sp} {...q} total={data.total} />
      {canEdit && (
        <div className="mt-4 space-y-2">
          {data.items.map((s) => (
            <details key={s.id} className="rounded-lg border border-line bg-paper p-4">
              <summary className="cursor-pointer text-sm font-medium">
                {t("editSupplier")}: {s.name}
              </summary>
              <div className="mt-4">
                <Form form="supplierEdit" id={s.id} defaults={s as unknown as Record<string, unknown>} columns={3} />
              </div>
            </details>
          ))}
          <Card title={t("newSupplier")} className="mt-4">
            <Form form="supplierCreate" defaults={{ currencyCode: "AED", paymentTermsDays: 30, isActive: true }} columns={3} />
          </Card>
        </div>
      )}
    </>
  );
}
