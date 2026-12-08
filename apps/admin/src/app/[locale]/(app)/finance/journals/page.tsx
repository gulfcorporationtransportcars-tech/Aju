import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, Empty, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { accounts } from "@/lib/options";
import type { Page } from "@/lib/types";

const SOURCES = ["MANUAL", "SALES_INVOICE", "CREDIT_NOTE", "SUPPLIER_BILL", "PAYMENT_RECEIVED", "PAYMENT_MADE", "EXPENSE", "STOCK_ADJUSTMENT", "COGS", "PAYROLL", "AD_SPEND", "OPENING"];

interface Journal {
  id: string;
  number: string;
  date: string;
  source: string;
  memo: string;
  reversalOfId: string | null;
  lines: { id: string; debit: string; credit: string; description: string | null; account: { code: string; name: string } }[];
}

/** The general ledger: every posting, newest first. Entries are never edited, only reversed. */
export default async function JournalsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const source = SOURCES.includes(sp.source ?? "") ? sp.source : undefined;
  const manage = hasPermission(me.permissions, "finance:manage");
  const [data, accts] = await Promise.all([load(locale, () => api<Page<Journal>>("/finance/journals", { query: { page: q.page, pageSize: 20, source, from: sp.from, to: sp.to } })), manage ? accounts() : []]);
  const money = (v: string) => (Number(v) ? aed(v, locale) : "");
  return (
    <>
      <PageTitle title={t("finance")} subtitle={t("journalsHelp")} />
      <ModuleNav module="finance" active="journals" />
      <Toolbar base="/finance/journals" query={sp} search={false} filters={[{ name: "source", label: tf("source"), options: SOURCES.map((v) => ({ value: v, label: te(v) })) }]} />
      {data.items.length === 0 && <Empty>{t("noEntries")}</Empty>}
      <div className="space-y-3">
        {data.items.map((j) => (
          <Card key={j.id}>
            <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">
                  <span dir="ltr">{j.number}</span> · {date(j.date, locale)} · <EnumText value={j.source} />
                </p>
                <p className="text-sm text-muted">{j.memo}</p>
              </div>
              {manage && !j.reversalOfId && <ActionButton action="journalReverse" id={j.id} />}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-sm">
                <tbody className="divide-y divide-line">
                  {j.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-1.5">
                        <span dir="ltr">{l.account.code}</span> · {l.account.name}
                        {l.description ? <span className="text-muted"> · {l.description}</span> : null}
                      </td>
                      <td className="w-32 py-1.5 text-end tabular-nums">{money(l.debit)}</td>
                      <td className="w-32 py-1.5 text-end tabular-nums">{money(l.credit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>
      <Pager base="/finance/journals" query={sp} page={q.page} pageSize={20} total={data.total} />
      {manage && (
        <Card title={t("newJournal")} subtitle={t("newJournalHelp")} className="mt-4">
          <Form form="journalCreate" options={{ accounts: accts }} defaults={{ date: new Date().toISOString().slice(0, 10) }} />
        </Card>
      )}
    </>
  );
}
