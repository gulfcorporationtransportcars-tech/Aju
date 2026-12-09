import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface AdClient {
  id: string;
  code: string;
  companyName: string;
  industry: string | null;
  emirate: string | null;
  status: string;
  _count: { campaigns: number; contracts: number };
}

export default async function AgencyClientsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const ta = await getTranslations("agency");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = ["PROSPECT", "ACTIVE", "PAUSED", "ENDED"].includes(sp.status ?? "") ? sp.status : undefined;
  const data = await load(locale, () => api<Page<AdClient>>("/agency/clients", { query: { ...q, status } }));
  return (
    <>
      <PageTitle title={t("agency")} subtitle={ta("help")} />
      <ModuleNav module="agency" active="agencyClients" />
      <Toolbar base="/agency" query={sp} filters={[{ name: "status", label: tf("status"), options: ["PROSPECT", "ACTIVE", "PAUSED", "ENDED"].map((v) => ({ value: v, label: te(v) })) }]}>
        {hasPermission(me.permissions, "agency:manage") && <NewButton href="/agency/new" label={ta("newClient")} />}
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(c) => `/agency/${c.id}`}
        columns={[
          { key: "companyName" },
          { key: "code", render: (c) => <span dir="ltr">{c.code}</span>, wideOnly: true },
          { key: "industry", render: (c) => c.industry ?? "—" },
          { key: "emirate", render: (c) => c.emirate ?? "—", wideOnly: true },
          { key: "campaigns", align: "end", render: (c) => c._count.campaigns },
          { key: "contracts", align: "end", render: (c) => c._count.contracts },
          { key: "status", render: (c) => <Status value={c.status} /> },
        ]}
      />
      <Pager base="/agency" query={sp} {...q} total={data.total} />
    </>
  );
}
