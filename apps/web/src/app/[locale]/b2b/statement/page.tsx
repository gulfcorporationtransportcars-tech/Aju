import { getTranslations } from "next-intl/server";
import { btn, Card, input, PageTitle, Table } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, one, portalPage, type SearchParams } from "@/lib/me";
import type { Statement } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("statementTitle") };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function TradeStatement({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await portalPage(params, "B2B_CUSTOMER", "/b2b/statement");
  const sp = await searchParams;
  const t = await getTranslations("b2b");
  const from = ISO.test(one(sp.from) ?? "") ? one(sp.from) : undefined;
  const to = ISO.test(one(sp.to) ?? "") ? one(sp.to) : undefined;
  const st = await load(locale, () => api<Statement>("/portal/b2b/statement", { query: { from, to: to ? `${to}T23:59:59+04:00` : undefined } }));
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <PageTitle title={t("statementTitle")} subtitle={st.customer.companyName} />
      <form action={`/${locale}/b2b/statement`} className="mb-5 flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{t("from")}</span>
          <input type="date" name="from" defaultValue={from} className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{t("to")}</span>
          <input type="date" name="to" defaultValue={to} className={input} />
        </label>
        <button type="submit" className={btn.small}>{t("show")}</button>
      </form>
      <Card>
        <Table
          empty={t("noLines")}
          head={[{ label: t("date") }, { label: t("type") }, { label: t("number") }, { label: t("debit"), end: true }, { label: t("credit"), end: true }, { label: t("balance"), end: true }]}
          rows={st.lines.map((l, i) => ({
            key: `${l.number}-${i}`,
            cells: [date(l.date, locale), t(l.type), <span key="n" dir="ltr">{l.number}</span>, Number(l.debit) ? fmt(l.debit) : "", Number(l.credit) ? fmt(l.credit) : "", <span key="b" className="tabular-nums">{fmt(l.balance)}</span>],
          }))}
        />
        <p className="mt-4 flex justify-between border-t border-line pt-3 font-semibold">
          <span>{t("closing")}</span>
          <span className="tabular-nums" data-testid="closing">{fmt(st.closingBalanceAed)}</span>
        </p>
      </Card>
    </>
  );
}
