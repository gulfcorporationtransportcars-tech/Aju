import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable, listQuery, Pager } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { bankAccounts, expenseAccounts } from "@/lib/options";
import type { Page } from "@/lib/types";

interface Expense {
  id: string;
  number: string;
  date: string;
  vendor: string | null;
  description: string;
  amount: string;
  vatAmount: string;
  total: string;
  paidVia: string | null;
  receiptUrl: string | null;
  account: { code: string; name: string };
}

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const manage = hasPermission(me.permissions, "finance:manage");
  const [data, accts, banks] = await Promise.all([load(locale, () => api<Page<Expense>>("/finance/expenses", { query: { page: q.page, pageSize: q.pageSize } })), manage ? expenseAccounts() : [], manage ? bankAccounts() : []]);
  return (
    <>
      <PageTitle title={t("finance")} />
      <ModuleNav module="finance" active="expenses" />
      <DataTable
        rows={data.items}
        columns={[
          { key: "date", render: (e) => date(e.date, locale) },
          { key: "description", render: (e) => (e.receiptUrl ? <a href={e.receiptUrl} target="_blank" rel="noreferrer" className="hover:underline">{e.description} ↗</a> : e.description) },
          { key: "vendor", render: (e) => e.vendor ?? "—", wideOnly: true },
          { key: "accountCode", render: (e) => `${e.account.code} · ${e.account.name}`, wideOnly: true },
          { key: "paidVia", render: (e) => <EnumText value={e.paidVia} />, wideOnly: true },
          { key: "vatAmount", align: "end", render: (e) => aed(e.vatAmount, locale) },
          { key: "total", align: "end", render: (e) => aed(e.total, locale) },
        ]}
      />
      <Pager base="/finance/expenses" query={sp} {...q} total={data.total} />
      {manage && (
        <Card title={t("newExpense")} subtitle={t("newExpenseHelp")} className="mt-4">
          <Form form="expenseCreate" options={{ expenseAccounts: accts, bankAccounts: banks }} defaults={{ date: new Date().toISOString().slice(0, 10), paidVia: "BANK_TRANSFER", vatAmount: "0" }} columns={3} />
        </Card>
      )}
    </>
  );
}
