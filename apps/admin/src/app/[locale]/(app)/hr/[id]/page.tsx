import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackLink, Details, Status } from "@/components/detail";
import { DataTable } from "@/components/list";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import { staffUsers } from "@/lib/options";

interface Employee {
  id: string;
  employeeNo: string;
  fullName: string;
  position: string;
  department: string | null;
  nationality: string | null;
  status: string;
  joinDate: string;
  basicSalaryAed: string;
  allowancesAed: string;
  commissionPct: string;
  bankName: string | null;
  iban: string | null;
  molPersonalId: string | null;
  emiratesIdNo: string | null;
  emiratesIdExpiry: string | null;
  visaExpiry: string | null;
  passportNo: string | null;
  passportExpiry: string | null;
  userId: string | null;
  annualLeaveTakenThisYear: number;
  expiries: { what: string; expiresOn: string; daysLeft: number }[];
  leaves: { id: string; type: string; status: string; startDate: string; endDate: string; reason: string | null }[];
  payslips: { id: string; period: string; netAed: string; paidAt: string | null }[];
}

export default async function EmployeePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireStaff(locale);
  const t = await getTranslations("pages");
  const tc = await getTranslations("common");
  const e = await load(locale, async () => {
    try {
      return await api<Employee>(`/hr/employees/${encodeURIComponent(id)}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) notFound();
      throw err;
    }
  });
  const users = await staffUsers();
  return (
    <>
      <BackLink href="/hr" />
      <PageTitle title={e.fullName} subtitle={`${e.employeeNo} · ${e.position}`} actions={<Status value={e.status} />} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t("employment")} className="lg:col-span-2">
          <Details
            items={[
              ["joinDate", date(e.joinDate, locale)],
              ["department", e.department],
              ["nationality", e.nationality],
              ["basicSalaryAed", aed(e.basicSalaryAed, locale)],
              ["allowancesAed", aed(e.allowancesAed, locale)],
              ["commissionPct", `${Number(e.commissionPct)}%`],
              ["bankName", e.bankName],
              ["iban", e.iban ? <span dir="ltr">{e.iban}</span> : null],
              ["molPersonalId", e.molPersonalId],
              ["annualLeaveTaken", tc("days", { count: e.annualLeaveTakenThisYear })],
            ]}
          />
        </Card>
        <Card title={t("papers")}>
          <Details
            columns={2}
            items={[
              ["emiratesIdNo", e.emiratesIdNo ? <span dir="ltr">{e.emiratesIdNo}</span> : null],
              ["emiratesIdExpiry", e.emiratesIdExpiry ? date(e.emiratesIdExpiry, locale) : null],
              ["visaExpiry", e.visaExpiry ? date(e.visaExpiry, locale) : null],
              ["passportNo", e.passportNo],
              ["passportExpiry", e.passportExpiry ? date(e.passportExpiry, locale) : null],
            ]}
          />
        </Card>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("leave")}>
          <DataTable
            rows={e.leaves}
            columns={[
              { key: "type", render: (l) => <Status value={l.type} /> },
              { key: "dates", render: (l) => `${date(l.startDate, locale)} – ${date(l.endDate, locale)}` },
              { key: "status", render: (l) => <Status value={l.status} /> },
            ]}
          />
        </Card>
        <Card title={t("payslips")}>
          <DataTable
            rows={e.payslips}
            href={(p) => `/hr/payroll?period=${p.period}`}
            columns={[
              { key: "period" },
              { key: "netAed", align: "end", render: (p) => aed(p.netAed, locale) },
              { key: "paidAt", render: (p) => (p.paidAt ? date(p.paidAt, locale) : <Status value="UNPAID" />) },
            ]}
          />
        </Card>
      </div>
      <Card title={t("editEmployee")} className="mt-4">
        <Form form="hrEmployeeEdit" id={e.id} defaults={e as unknown as Record<string, unknown>} options={{ staffUsers: users }} columns={3} />
      </Card>
    </>
  );
}
