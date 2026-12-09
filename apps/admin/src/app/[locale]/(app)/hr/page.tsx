import { getTranslations, setRequestLocale } from "next-intl/server";
import { Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { NewButton } from "@/components/detail";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import type { Page } from "@/lib/types";
import { HrNav } from "./nav";

interface Employee {
  id: string;
  employeeNo: string;
  fullName: string;
  position: string;
  department: string | null;
  status: string;
  joinDate: string;
  basicSalaryAed: string;
  allowancesAed: string;
  expiries: { what: string; daysLeft: number }[];
}

export default async function EmployeesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const te = await getTranslations("e");
  const tf = await getTranslations("f");
  const data = await load(locale, () => api<Page<Employee>>("/hr/employees", { query: { ...q, status: sp.status } }));
  return (
    <>
      <PageTitle title={t("hr")} />
      <HrNav active="employees" />
      <Toolbar base="/hr" query={sp} filters={[{ name: "status", label: tf("status"), options: ["ACTIVE", "ON_LEAVE", "TERMINATED"].map((v) => ({ value: v, label: te(v) })) }]}>
        <NewButton href="/hr/new" label={t("newEmployee")} />
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(r) => `/hr/${r.id}`}
        columns={[
          { key: "fullName", render: (r) => `${r.fullName}` },
          { key: "employeeNo" },
          { key: "position", render: (r) => [r.position, r.department].filter(Boolean).join(" · ") },
          { key: "joinDate", render: (r) => date(r.joinDate, locale), wideOnly: true },
          { key: "monthlyPay", align: "end", render: (r) => aed(Number(r.basicSalaryAed) + Number(r.allowancesAed), locale, { decimals: 0 }) },
          { key: "status", render: (r) => <Status value={r.status} /> },
        ]}
      />
      <Pager base="/hr" query={sp} {...q} total={data.total} />
    </>
  );
}
