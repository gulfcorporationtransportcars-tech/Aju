import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { bankAccounts, customers } from "@/lib/options";

const STATUSES = ["RECEIVED", "DEPOSITED", "CLEARED", "BOUNCED"];

interface Pdc {
  id: string;
  chequeNo: string;
  bankName: string;
  chequeDate: string;
  amount: string;
  status: string;
  notes: string | null;
  customer: { companyName: string } | null;
}

export default async function PdcsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const manage = hasPermission(me.permissions, "finance:manage");
  const [rows, banks, c] = await Promise.all([load(locale, () => api<Pdc[]>("/finance/pdcs", { query: { status } })), manage ? bankAccounts() : [], manage ? customers() : []]);
  const today = Date.now();
  return (
    <>
      <PageTitle title={t("finance")} subtitle={t("pdcHelp")} />
      <ModuleNav module="finance" active="cheques" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div>
          <Toolbar base="/finance/pdcs" query={sp} search={false} filters={[{ name: "status", label: tf("status"), options: STATUSES.map((v) => ({ value: v, label: te(v) })) }]} />
          <DataTable
            rows={rows}
            columns={[
              { key: "chequeNo", render: (p) => <span dir="ltr">{p.chequeNo}</span> },
              { key: "customerId", render: (p) => p.customer?.companyName ?? "—" },
              { key: "bankName", wideOnly: true },
              { key: "chequeDate", render: (p) => <span className={p.status === "RECEIVED" && new Date(p.chequeDate).getTime() <= today ? "font-medium text-good" : ""}>{date(p.chequeDate, locale)}</span> },
              { key: "amount", align: "end", render: (p) => aed(p.amount, locale) },
              { key: "status", render: (p) => <Status value={p.status} /> },
              {
                key: "actions",
                render: (p) =>
                  manage ? (
                    <span className="flex flex-wrap gap-2">
                      {p.status === "RECEIVED" && new Date(p.chequeDate).getTime() <= today && <ActionButton action="pdcDeposit" id={p.id} options={{ bankAccounts: banks }} />}
                      {p.status === "DEPOSITED" && <ActionButton action="pdcClear" id={p.id} />}
                      {(p.status === "RECEIVED" || p.status === "DEPOSITED") && <ActionButton action="pdcBounce" id={p.id} />}
                    </span>
                  ) : (
                    ""
                  ),
              },
            ]}
          />
        </div>
        {manage && (
          <Card title={t("newPdc")}>
            <Form form="pdcCreate" options={{ customers: c }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
