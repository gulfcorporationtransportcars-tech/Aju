import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { DataTable, listQuery, Pager } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface Activity {
  id: string;
  type: string;
  subject: string;
  dueAt: string | null;
  doneAt: string | null;
  customerId: string | null;
  createdAt: string;
}

export default async function ActivitiesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const open = sp.open !== "0";
  // The API treats any value of `open` as true, so "all" simply leaves it out
  const data = await load(locale, () => api<Page<Activity>>("/crm/activities", { query: { page: q.page, pageSize: q.pageSize, open: open ? "1" : undefined } }));
  const now = Date.now();
  return (
    <>
      <PageTitle title={t("crm")} subtitle={t("activitiesHelp")} />
      <ModuleNav module="crm" active="activities" />
      <div className="mb-4 flex gap-1 text-sm">
        <Link href="/crm/activities" className={`rounded-md px-3 py-1.5 ${open ? "bg-paper font-medium shadow-sm" : "text-muted"}`}>
          {t("toDo")}
        </Link>
        <Link href="/crm/activities?open=0" className={`rounded-md px-3 py-1.5 ${!open ? "bg-paper font-medium shadow-sm" : "text-muted"}`}>
          {t("allActivities")}
        </Link>
      </div>
      <DataTable
        rows={data.items}
        href={(a) => (a.customerId ? `/crm/${a.customerId}` : null)}
        columns={[
          { key: "subject" },
          { key: "type", render: (a) => <EnumText value={a.type} /> },
          { key: "dueAt", render: (a) => (a.dueAt ? <span className={!a.doneAt && new Date(a.dueAt).getTime() < now ? "font-medium text-danger" : ""}>{date(a.dueAt, locale)}</span> : "—") },
          { key: "doneAt", render: (a) => (a.doneAt ? `✓ ${date(a.doneAt, locale)}` : <ActionButton action="activityDone" id={a.id} />) },
        ]}
      />
      <Pager base="/crm/activities" query={sp} {...q} total={data.total} />
    </>
  );
}
