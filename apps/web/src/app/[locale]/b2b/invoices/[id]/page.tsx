import { getTranslations } from "next-intl/server";
import { PrintButton } from "@/components/portal/PrintButton";
import { StatusPill, Table, toneOf } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { B2bInvoiceDetail } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("invoicesTitle") };
}

/** The customer's own tax invoice, in English and Arabic, ready to print. */
export default async function TradeInvoice({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = await params;
  const { locale } = await portalPage(params, "B2B_CUSTOMER", `/b2b/invoices/${id}`);
  const t = await getTranslations("b2b");
  const te = await getTranslations("e");
  const inv = await load(locale, () => api<B2bInvoiceDetail>(`/portal/b2b/invoices/${encodeURIComponent(id)}`));
  const fmt = (v: string) => aed(v, locale);
  const bill = inv.billToSnapshot ?? {};
  const seller = inv.seller ?? {};
  return (
    <article className="mx-auto max-w-4xl rounded-sm border border-line bg-paper p-5 sm:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="font-heading text-3xl font-semibold">
            {inv.title.en} <span className="block text-2xl" lang="ar" dir="rtl">{inv.title.ar}</span>
          </h1>
          <p className="mt-2 font-medium" dir="ltr">{inv.number}</p>
          <p className="text-sm text-muted">{t("issued", { date: date(inv.issueDate, locale) })}{inv.dueDate ? ` · ${t("due")}: ${date(inv.dueDate, locale)}` : ""}</p>
        </div>
        <div className="flex items-center gap-3">
          <StatusPill tone={toneOf(inv.status)} label={te.has(inv.status) ? te(inv.status) : inv.status} />
          <PrintButton label={t("print")} />
        </div>
      </header>
      <div className="grid gap-6 border-b border-line py-5 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted">{t("seller")}</p>
          <p className="font-medium">{seller.legalName}</p>
          {seller.legalNameAr && <p lang="ar" dir="rtl">{seller.legalNameAr}</p>}
          <p className="text-muted">{seller.businessAddress}</p>
          {seller.trn && <p>{t("trn", { trn: seller.trn })}</p>}
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted">{t("billTo")}</p>
          <p className="font-medium">{bill.companyName}</p>
          <p className="text-muted">{[bill.address, bill.city, bill.emirate].filter(Boolean).join(", ")}</p>
          {inv.customerTrn && <p>{t("trn", { trn: inv.customerTrn })}</p>}
        </div>
      </div>
      <div className="py-5">
        <Table
          head={[{ label: t("description") }, { label: t("qty"), end: true }, { label: t("unitPrice"), end: true }, { label: t("net"), end: true }, { label: t("vat"), end: true }]}
          rows={inv.lines.map((l, i) => ({
            key: String(i),
            cells: [l.description, Number(l.quantity), fmt(l.unitPrice), fmt(l.lineTotal), `${fmt(l.vatAmount)} (${Number(l.vatRate)}%)`],
          }))}
        />
      </div>
      <dl className="ms-auto max-w-xs space-y-1 text-sm tabular-nums">
        <div className="flex justify-between"><dt>{t("subtotal")}</dt><dd>{fmt(inv.subtotal)}</dd></div>
        <div className="flex justify-between"><dt>{t("vat")}</dt><dd>{fmt(inv.vatAmountAed)}</dd></div>
        <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><dt>{t("total")}</dt><dd>{fmt(inv.totalAed)}</dd></div>
        <div className="flex justify-between text-muted"><dt>{t("paid")}</dt><dd>{fmt(inv.amountPaid)}</dd></div>
        <div className="flex justify-between font-medium"><dt>{t("balance")}</dt><dd>{fmt(inv.balance)}</dd></div>
      </dl>
      {inv.signatoryName && (
        <p className="mt-8 border-t border-line pt-4 text-sm">
          <span className="text-xs uppercase tracking-wide text-muted">{t("signatory")}</span>
          <span className="block font-medium">{inv.signatoryName}{inv.signatoryTitle ? `, ${inv.signatoryTitle}` : ""}</span>
        </p>
      )}
    </article>
  );
}
