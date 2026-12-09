import { getTranslations } from "next-intl/server";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Kpi, PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage } from "@/lib/me";

interface Evidence {
  missing: { invoiceId: string; number: string; customer: string | null; country: string | null; totalAed: string; issueDate: string; deadline: string; daysLeft: number }[];
  atRiskVatAed: string;
  withEvidence: number;
}

export default async function ExportEvidencePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await staffPage(params);
  const t = await getTranslations("pages");
  const tc = await getTranslations("common");
  const d = await load(locale, () => api<Evidence>("/shipping/export-evidence"));
  return (
    <>
      <PageTitle title={t("shipping")} subtitle={t("exportEvidenceHelp")} />
      <ModuleNav module="shipping" active="exportEvidence" />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label={t("missingEvidence")} value={String(d.missing.length)} tone={d.missing.length ? "warning" : "good"} />
        <Kpi label={t("vatAtRisk")} value={aed(d.atRiskVatAed, locale)} tone={Number(d.atRiskVatAed) ? "danger" : "good"} />
        <Kpi label={t("withEvidence")} value={String(d.withEvidence)} />
      </div>
      <DataTable
        rows={d.missing.map((m) => ({ ...m, id: m.invoiceId }))}
        href={(m) => `/sales/invoices/${m.invoiceId}`}
        columns={[
          { key: "number" },
          { key: "customerId", render: (m) => m.customer ?? "—" },
          { key: "country", render: (m) => m.country ?? "—" },
          { key: "issueDate", render: (m) => date(m.issueDate, locale) },
          { key: "totalAed", align: "end", render: (m) => aed(m.totalAed, locale) },
          { key: "deadline", render: (m) => <StatusPill tone={m.daysLeft < 0 ? "danger" : m.daysLeft <= 14 ? "warning" : "neutral"} label={`${date(m.deadline, locale)} · ${m.daysLeft < 0 ? `-${tc("days", { count: -m.daysLeft })}` : tc("days", { count: m.daysLeft })}`} /> },
        ]}
      />
    </>
  );
}
