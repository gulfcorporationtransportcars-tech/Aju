import { getTranslations } from "next-intl/server";
import { EnumText, NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

const TYPES = ["RETAILER", "SALON", "ONLINE_SELLER", "DISTRIBUTOR", "EXPORT_BUYER", "CORPORATE", "OTHER"];
const STATUSES = ["PROSPECT", "PENDING_VERIFICATION", "ACTIVE", "ON_HOLD", "BLOCKED"];

interface Customer {
  id: string;
  code: string;
  type: string;
  status: string;
  companyName: string;
  emirate: string | null;
  countryCode: string;
  priceTier: string;
  creditLimitAed: string;
  paymentTermsDays: number;
  phone: string | null;
  salesperson: { fullName: string } | null;
}

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const type = TYPES.includes(sp.type ?? "") ? sp.type : undefined;
  const status = STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const data = await load(locale, () => api<Page<Customer>>("/crm/customers", { query: { ...q, type, status } }));
  return (
    <>
      <PageTitle title={t("crm")} />
      <ModuleNav module="crm" active="customers" />
      <Toolbar base="/crm" query={sp} filters={[{ name: "type", label: tf("type"), options: TYPES.map((v) => ({ value: v, label: te(v) })) }, { name: "status", label: tf("status"), options: STATUSES.map((v) => ({ value: v, label: te(v) })) }]}>
        <NewButton href="/crm/new" label={t("newCustomer")} />
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(c) => `/crm/${c.id}`}
        columns={[
          { key: "companyName" },
          { key: "code", render: (c) => <span dir="ltr">{c.code}</span>, wideOnly: true },
          { key: "type", render: (c) => <EnumText value={c.type} /> },
          { key: "emirate", render: (c) => c.emirate ?? c.countryCode },
          { key: "priceTier" },
          { key: "creditLimitAed", align: "end", render: (c) => (Number(c.creditLimitAed) ? aed(c.creditLimitAed, locale, { decimals: 0 }) : "—") },
          { key: "salespersonId", render: (c) => c.salesperson?.fullName ?? "—", wideOnly: true },
          { key: "status", render: (c) => <Status value={c.status} /> },
        ]}
      />
      <Pager base="/crm" query={sp} {...q} total={data.total} />
    </>
  );
}
