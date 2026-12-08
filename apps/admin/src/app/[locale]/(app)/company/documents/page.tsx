import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, NewButton } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { Card, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { DOCUMENT_TYPES } from "@/lib/forms/modules/company";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface CompanyStatus {
  documents: { id: string; type: string; title: string; number: string | null; expiresOn: string | null; daysLeft: number | null; state: "NO_EXPIRY" | "EXPIRED" | "EXPIRING" | "VALID"; fileMissing: boolean }[];
  missing: string[];
}
interface Doc {
  id: string;
  type: string;
  title: string;
  number: string | null;
  expiresOn: string | null;
  daysLeft: number | null;
  isCompanyDoc: boolean;
  fileUrl: string;
}

export default async function DocumentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const tc = await getTranslations("common");
  const type = (DOCUMENT_TYPES as readonly string[]).includes(sp.type ?? "") ? sp.type : undefined;
  const expiring = ["30", "90"].includes(sp.expiring ?? "") ? sp.expiring : undefined;
  const [status, data] = await Promise.all([load(locale, () => api<CompanyStatus>("/documents/company-status")), load(locale, () => api<Page<Doc>>("/documents", { query: { ...q, type, expiringWithinDays: expiring } }))]);
  const manage = hasPermission(me.permissions, "document:manage");
  const tone = (s: string) => (s === "EXPIRED" ? "danger" : s === "EXPIRING" ? "warning" : s === "VALID" ? "good" : "neutral");
  const left = (d: number | null) => (d === null ? te("NO_EXPIRY") : d < 0 ? t("expiredAgo", { days: tc("days", { count: -d }) }) : t("expiresInDays", { days: tc("days", { count: d }) }));
  return (
    <>
      <PageTitle title={t("documents")} subtitle={t("documentsHelp")} actions={manage ? <div className="flex gap-2"><ActionButton action="documentAlertsRun" /><NewButton href="/company/documents/new" label={t("newDocument")} /></div> : undefined} />
      <Card title={t("companyLicences")} subtitle={t("companyLicencesHelp")}>
        <ul className="divide-y divide-line">
          {status.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <Link href={`/company/documents/${d.id}`} className="min-w-0 hover:underline">
                <span className="block text-sm font-medium">{d.title}</span>
                <span className="block text-xs text-muted">
                  <EnumText value={d.type} />
                  {d.number ? ` · ${d.number}` : ""}
                  {d.expiresOn ? ` · ${date(d.expiresOn, locale)}` : ""}
                  {d.fileMissing ? ` · ${t("fileMissing")}` : ""}
                </span>
              </Link>
              <StatusPill tone={tone(d.state)} label={left(d.daysLeft)} />
            </li>
          ))}
        </ul>
        {status.missing.length > 0 && (
          <p className="mt-3 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">
            {t("missingLicences")}: {status.missing.map((m) => te(m)).join(", ")}
          </p>
        )}
      </Card>
      <div className="mt-6">
        <Toolbar base="/company/documents" query={sp} filters={[{ name: "type", label: tf("type"), options: DOCUMENT_TYPES.map((v) => ({ value: v, label: te(v) })) }, { name: "expiring", label: tf("expiresOn"), options: [{ value: "30", label: t("within30") }, { value: "90", label: t("within90") }] }]} />
        <DataTable
          rows={data.items}
          href={(d) => `/company/documents/${d.id}`}
          columns={[
            { key: "title" },
            { key: "type", render: (d) => <EnumText value={d.type} /> },
            { key: "number", render: (d) => d.number ?? "—", wideOnly: true },
            { key: "expiresOn", render: (d) => (d.expiresOn ? date(d.expiresOn, locale) : "—") },
            { key: "daysLeft", render: (d) => (d.daysLeft === null ? "—" : <StatusPill tone={d.daysLeft < 0 ? "danger" : d.daysLeft <= 30 ? "warning" : "neutral"} label={left(d.daysLeft)} />) },
          ]}
        />
        <Pager base="/company/documents" query={sp} {...q} total={data.total} />
      </div>
    </>
  );
}
