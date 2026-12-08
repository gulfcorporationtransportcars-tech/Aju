import { getTranslations } from "next-intl/server";
import { DataTable, listQuery, Pager } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
  createdAt: string;
  user: { fullName: string } | null;
  after: Record<string, unknown> | null;
}

/** Who did what, and when. Nothing here can be edited. */
export default async function AuditPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const data = await load(locale, () => api<Page<AuditRow>>("/audit", { query: { page: q.page, pageSize: 50, entityType: sp.entityType, entityId: sp.entityId, userId: sp.userId } }));
  const summary = (a: AuditRow) => {
    const after = a.after ?? {};
    const keys = ["number", "title", "companyName", "name", "fullName", "status", "changed"].filter((k) => after[k] !== undefined);
    return keys.map((k) => `${k}: ${Array.isArray(after[k]) ? (after[k] as unknown[]).join(", ") : String(after[k])}`).join(" · ");
  };
  return (
    <>
      <PageTitle title={t("settings")} subtitle={t("auditHelp")} />
      <ModuleNav module="settings" active="auditLog" />
      <DataTable
        rows={data.items}
        columns={[
          { key: "createdAt", render: (a) => dateTime(a.createdAt, locale) },
          { key: "by", render: (a) => a.user?.fullName ?? "—" },
          { key: "action" },
          { key: "entityType" },
          { key: "details", render: (a) => <span className="text-xs text-muted">{summary(a) || "—"}</span>, wideOnly: true },
        ]}
      />
      <Pager base="/settings/audit" query={sp} page={q.page} pageSize={50} total={data.total} />
    </>
  );
}
