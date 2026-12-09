import { getTranslations } from "next-intl/server";
import { Card, PageTitle, StatusPill, Table, toneOf } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { B2bInvoice } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("invoicesTitle") };
}

export default async function TradeInvoices({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "B2B_CUSTOMER", "/b2b/invoices");
  const t = await getTranslations("b2b");
  const te = await getTranslations("e");
  const invoices = await load(locale, () => api<B2bInvoice[]>("/portal/b2b/invoices"));
  return (
    <>
      <PageTitle title={t("invoicesTitle")} />
      <Card>
        <Table
          empty={t("noInvoices")}
          head={[{ label: t("number") }, { label: t("date") }, { label: t("due") }, { label: t("status") }, { label: t("total"), end: true }, { label: t("balance"), end: true }]}
          rows={invoices.map((i) => ({
            key: i.id,
            cells: [
              <Link key="n" href={`/b2b/invoices/${i.id}`} className="font-medium underline-offset-4 hover:underline" dir="ltr">
                {i.number}
              </Link>,
              date(i.issueDate, locale),
              i.dueDate ? date(i.dueDate, locale) : "—",
              <StatusPill key="s" tone={i.isOverdue ? "danger" : toneOf(i.status)} label={i.isOverdue ? t("overdueTag") : te.has(i.status) ? te(i.status) : i.status} />,
              <span key="t" className="tabular-nums">{aed(i.totalAed, locale)}</span>,
              <span key="b" className="tabular-nums">{aed(i.balance, locale)}</span>,
            ],
          }))}
        />
      </Card>
    </>
  );
}
