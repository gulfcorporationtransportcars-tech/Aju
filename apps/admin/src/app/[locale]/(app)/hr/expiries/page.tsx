import { getTranslations, setRequestLocale } from "next-intl/server";
import { DataTable } from "@/components/list";
import { PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import { HrNav } from "../nav";

export default async function ExpiriesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale);
  const t = await getTranslations("pages");
  const te = await getTranslations("e");
  const tc = await getTranslations("common");
  const rows = await load(locale, () => api<{ employeeId: string; fullName: string; what: string; expiresOn: string; daysLeft: number }[]>("/hr/expiries", { query: { days: 90 } }));
  return (
    <>
      <PageTitle title={t("hr")} subtitle={t("hrExpiriesHelp")} />
      <HrNav active="expiries" />
      <DataTable
        rows={rows.map((r, i) => ({ ...r, id: `${r.employeeId}-${i}` }))}
        href={(r) => `/hr/${r.employeeId}`}
        columns={[
          { key: "fullName" },
          { key: "document", render: (r) => (te.has(r.what) ? te(r.what) : r.what) },
          { key: "expiresOn", render: (r) => date(r.expiresOn, locale) },
          { key: "daysLeft", render: (r) => <StatusPill tone={r.daysLeft < 0 ? "danger" : r.daysLeft <= 30 ? "warning" : "neutral"} label={r.daysLeft < 0 ? `-${tc("days", { count: -r.daysLeft })}` : tc("days", { count: r.daysLeft })} /> },
        ]}
      />
    </>
  );
}
