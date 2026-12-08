import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable, Toolbar } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import { employees } from "@/lib/options";
import { HrNav } from "../nav";

interface Leave {
  id: string;
  type: string;
  status: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  employee: { fullName: string; employeeNo: string };
}

export default async function LeavePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const me = await requireStaff(locale);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const te = await getTranslations("e");
  const tf = await getTranslations("f");
  const canManage = hasPermission(me.permissions, "hr:manage");
  const rows = await load(locale, () => api<Leave[]>("/hr/leave", { query: { status: sp.status } }));
  return (
    <>
      <PageTitle title={t("hr")} />
      <HrNav active="leave" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div>
          <Toolbar base="/hr/leave" query={sp} search={false} filters={[{ name: "status", label: tf("status"), options: ["REQUESTED", "APPROVED", "REJECTED"].map((v) => ({ value: v, label: te(v) })) }]} />
          <DataTable
            rows={rows}
            columns={[
              { key: "employee", render: (l) => l.employee.fullName },
              { key: "type", render: (l) => te.has(l.type) ? te(l.type) : l.type },
              { key: "dates", render: (l) => `${date(l.startDate, locale)} – ${date(l.endDate, locale)}` },
              { key: "reason", wideOnly: true, render: (l) => l.reason ?? "—" },
              {
                key: "status",
                render: (l) =>
                  l.status === "REQUESTED" && canManage ? (
                    <span className="flex flex-wrap gap-2">
                      <ActionButton action="hrLeaveApprove" id={l.id} />
                      <ActionButton action="hrLeaveReject" id={l.id} />
                    </span>
                  ) : (
                    <Status value={l.status} />
                  ),
              },
            ]}
          />
        </div>
        <Card title={t("requestLeave")}>
          {canManage ? <Form form="hrLeaveForSomeone" options={{ employees: await employees() }} columns={1} compact /> : <Form form="hrLeaveMine" columns={1} compact />}
        </Card>
      </div>
    </>
  );
}
