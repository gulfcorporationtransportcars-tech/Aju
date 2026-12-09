import { getTranslations } from "next-intl/server";
import { NewButton, Status } from "@/components/detail";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage } from "@/lib/me";

export default async function ProposalsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await staffPage(params);
  const t = await getTranslations("pages");
  const ta = await getTranslations("agency");
  const rows = await load(locale, () => api<{ id: string; number: string; status: string; total: string; validUntil: string | null; createdAt: string; adClient: { companyName: string } }[]>("/agency/proposals"));
  return (
    <>
      <PageTitle title={t("agency")} subtitle={ta("proposalsHelp")} actions={<NewButton href="/agency/proposals/new" label={ta("newProposal")} />} />
      <ModuleNav module="agency" active="proposals" />
      <DataTable
        rows={rows}
        href={(p) => `/agency/proposals/${p.id}`}
        columns={[
          { key: "number", render: (p) => <span dir="ltr">{p.number}</span> },
          { key: "client", render: (p) => p.adClient.companyName },
          { key: "createdAt", render: (p) => date(p.createdAt, locale) },
          { key: "validUntil", render: (p) => (p.validUntil ? date(p.validUntil, locale) : "—"), wideOnly: true },
          { key: "total", align: "end", render: (p) => aed(p.total, locale) },
          { key: "status", render: (p) => <Status value={p.status} /> },
        ]}
      />
    </>
  );
}
