import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, staffPage } from "@/lib/me";
import { adClients, staffUsers } from "@/lib/options";

/** Agency tasks and the time logged on each client (it feeds profit per client). */
export default async function WorkPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const ta = await getTranslations("agency");
  const manage = hasPermission(me.permissions, "agency:manage");
  const tasks = await load(locale, () => api<{ id: string; title: string; status: string; priority: string; dueAt: string | null; adClientId: string | null; assignee: { fullName: string } | null }[]>("/agency/tasks"));
  const [clients, users] = await Promise.all([adClients(), manage ? staffUsers() : []]);
  const clientName = new Map(clients.map((c) => [c.value, c.label]));
  return (
    <>
      <PageTitle title={t("agency")} subtitle={ta("workHelp")} />
      <ModuleNav module="agency" active="work" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card title={ta("tasks")}>
          <DataTable
            rows={tasks}
            empty="—"
            columns={[
              { key: "title" },
              { key: "client", render: (x) => (x.adClientId ? (clientName.get(x.adClientId) ?? "—") : "—"), wideOnly: true },
              { key: "assigneeId", render: (x) => x.assignee?.fullName ?? "—" },
              { key: "priority", render: (x) => <EnumText value={x.priority} /> },
              { key: "dueAt", render: (x) => (x.dueAt ? date(x.dueAt, locale) : "—") },
              { key: "status", render: (x) => (manage ? <span className="flex flex-wrap items-center gap-2"><Status value={x.status} /><ActionButton action="taskStatus" id={x.id} /></span> : <Status value={x.status} />) },
            ]}
          />
        </Card>
        {manage && (
          <div className="space-y-4">
            <Card title={ta("logTime")} subtitle={ta("logTimeHelp")}>
              <Form form="timeLog" options={{ adClients: clients }} defaults={{ date: new Date().toISOString().slice(0, 10) }} columns={1} compact />
            </Card>
            <Card title={ta("newTask")}>
              <Form form="taskCreate" options={{ adClients: clients, staffUsers: users }} defaults={{ priority: "MEDIUM" }} columns={1} compact />
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
