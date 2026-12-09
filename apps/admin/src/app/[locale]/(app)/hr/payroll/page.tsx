import { getTranslations, setRequestLocale } from "next-intl/server";
import { Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import { bankAccounts } from "@/lib/options";
import { HrNav } from "../nav";

interface Payroll {
  period: string;
  totalNetAed: string;
  paid: boolean;
  payslips: { id: string; basicAed: string; allowancesAed: string; commissionAed: string; deductionsAed: string; netAed: string; paidAt: string | null; employee: { fullName: string; employeeNo: string; position: string } }[];
}

/** Previous month in Dubai time, e.g. "2026-11" during December. */
const lastMonth = () => {
  const now = new Date(Date.now() + 4 * 3_600_000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
};

export default async function PayrollPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ period?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale);
  const t = await getTranslations("pages");
  const tu = await getTranslations("ui");
  const sp = await searchParams;
  const period = /^\d{4}-\d{2}$/.test(sp.period ?? "") ? sp.period! : lastMonth();
  const data = await load(locale, () => api<Payroll>(`/hr/payroll/${period}`));
  const banks = data.payslips.length && !data.paid ? await bankAccounts() : [];
  return (
    <>
      <PageTitle title={t("hr")} />
      <HrNav active="payroll" />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <form className="flex items-end gap-2">
          <label className="block">
            <span className="mb-1 block text-xs text-muted">{t("month")}</span>
            <input type="month" name="period" defaultValue={period} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
          </label>
          <button className="rounded-md border border-line bg-paper px-3 py-2 text-sm">{tu("show")}</button>
        </form>
        {data.payslips.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <a href={`/api/files/wps/${period}`} className="rounded-md border border-line bg-paper px-4 py-2 text-sm hover:border-gold-deep">
              {t("downloadWps")}
            </a>
            {!data.paid && <ActionButton action="hrPayrollPay" id={period} options={{ bankAccounts: banks }} />}
          </div>
        )}
      </div>
      {data.payslips.length === 0 ? (
        <Card title={t("runPayrollFor", { period })}>
          <p className="mb-4 text-sm text-muted">{t("runPayrollHelp")}</p>
          <div className="max-w-xs">
            <Form form="hrPayrollRun" defaults={{ period }} columns={1} compact />
          </div>
        </Card>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Kpi label={t("netPay")} value={aed(data.totalNetAed, locale)} />
            <Kpi label={t("employees")} value={String(data.payslips.length)} />
            <Kpi label={t("paymentStatus")} value={data.paid ? "✓" : "—"} note={data.paid ? t("paid") : t("notPaidYet")} tone={data.paid ? "good" : "warning"} />
          </div>
          <DataTable
            rows={data.payslips}
            columns={[
              { key: "employee", render: (p) => p.employee.fullName },
              { key: "basicAed", align: "end", render: (p) => aed(p.basicAed, locale) },
              { key: "allowancesAed", align: "end", render: (p) => aed(p.allowancesAed, locale) },
              { key: "commissionAed", align: "end", render: (p) => aed(p.commissionAed, locale) },
              { key: "deductionsAed", align: "end", render: (p) => aed(p.deductionsAed, locale) },
              { key: "netAed", align: "end", render: (p) => <strong>{aed(p.netAed, locale)}</strong> },
              { key: "paidAt", render: (p) => (p.paidAt ? date(p.paidAt, locale) : <Status value="UNPAID" />) },
            ]}
          />
        </>
      )}
    </>
  );
}
