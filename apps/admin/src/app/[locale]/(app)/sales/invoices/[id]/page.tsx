import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { bankAccounts, warehouses } from "@/lib/options";
import { Totals } from "../../Totals";
import type { CustomerLabel } from "../../types";

interface InvoiceDetail {
  id: string;
  number: string;
  type: string;
  status: string;
  issueDate: string;
  dueDate: string | null;
  currencyCode: string;
  exchangeRate: string;
  subtotal: string;
  discount: string;
  vatAmount: string;
  total: string;
  totalAed: string;
  amountPaid: string;
  amountCredited: string;
  balance: string;
  customerTrn: string | null;
  signatoryName: string | null;
  signatoryTitle: string | null;
  salesOrderId: string | null;
  title: { en: string; ar: string };
  customer: CustomerLabel | null;
  lines: { id: string; description: string; quantity: string; unitPrice: string; discountPct: string; vatRate: string; vatAmount: string; lineTotal: string; vatCategory: string }[];
  creditNotes: { id: string; number: string; status: string; total: string; reason: string; issueDate: string }[];
  allocations: { id: string; amount: string; payment: { number: string; date: string; method: string } }[];
}

export default async function InvoicePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const te = await getTranslations("e");
  const inv = await loadOr404(locale, () => api<InvoiceDetail>(`/sales/invoices/${encodeURIComponent(id)}`));
  const fmt = (v: string) => (inv.currencyCode === "AED" ? aed(v, locale) : `${inv.currencyCode} ${Number(v).toFixed(2)}`);
  const open = Number(inv.balance) > 0 && inv.status !== "VOID";
  const canPay = open && hasPermission(me.permissions, "finance:manage") && inv.customer;
  const canCredit = open && hasPermission(me.permissions, "sales:manage") && inv.lines.some((l) => !!l.id);
  const overdue = open && inv.dueDate && new Date(inv.dueDate) < new Date();
  const [banks, w] = await Promise.all([canPay ? bankAccounts() : [], canCredit ? warehouses() : []]);
  return (
    <>
      <BackLink href="/sales/invoices" />
      <PageTitle
        title={`${locale === "ar" ? inv.title.ar : inv.title.en} ${inv.number}`}
        subtitle={inv.customer?.companyName}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {overdue ? <StatusPill tone="danger" label={te("OVERDUE")} /> : <Status value={inv.status} />}
            <a href={`/api/files/pdf/invoice/${inv.id}?lang=${locale}`} className="rounded-md border border-line bg-paper px-3 py-2 text-sm hover:border-gold-deep">PDF</a>
          </div>
        }
      />
      <Card>
        <Details
          columns={4}
          items={[
            ["customerId", inv.customer ? <Link key="c" href={`/crm/${inv.customer.id}`} className="text-gold-ink hover:underline">{inv.customer.companyName}</Link> : null],
            ["customerTrn", inv.customerTrn ? <span dir="ltr">{inv.customerTrn}</span> : null],
            ["issueDate", date(inv.issueDate, locale)],
            ["dueDate", inv.dueDate ? date(inv.dueDate, locale) : null],
            ["type", <EnumText key="t" value={inv.type} />],
            ["salesOrderId", inv.salesOrderId ? <Link key="o" href={`/sales/${inv.salesOrderId}`} className="text-gold-ink hover:underline">↗</Link> : null],
            ["signatoryName", inv.signatoryName ? `${inv.signatoryName}${inv.signatoryTitle ? `, ${inv.signatoryTitle}` : ""}` : null],
            ["exchangeRate", inv.currencyCode === "AED" ? null : inv.exchangeRate],
          ]}
        />
      </Card>
      <Card title={t("lines")} className="mt-4">
        <DataTable
          rows={inv.lines}
          columns={[
            { key: "description" },
            { key: "quantity", align: "end", render: (l) => Number(l.quantity) },
            { key: "unitPrice", align: "end", render: (l) => fmt(l.unitPrice) },
            { key: "vatRate", align: "end", render: (l) => `${Number(l.vatRate)}%` },
            { key: "vatAmount", align: "end", render: (l) => fmt(l.vatAmount), wideOnly: true },
            { key: "lineTotal", align: "end", render: (l) => fmt(l.lineTotal) },
          ]}
        />
        <Totals fmt={fmt} rows={[["subtotal", inv.subtotal], ["vatAmount", inv.vatAmount], ["total", inv.total], ["amountPaid", Number(inv.amountPaid) ? inv.amountPaid : null], ["amountCredited", Number(inv.amountCredited) ? inv.amountCredited : null], ["balance", inv.balance]]} />
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("payments")}>
          <DataTable rows={inv.allocations} columns={[{ key: "number", render: (a) => a.payment.number }, { key: "date", render: (a) => date(a.payment.date, locale) }, { key: "method", render: (a) => <EnumText value={a.payment.method} /> }, { key: "amount", align: "end", render: (a) => fmt(a.amount) }]} />
        </Card>
        <Card title={t("creditNotes")}>
          <DataTable rows={inv.creditNotes} columns={[{ key: "number" }, { key: "reason" }, { key: "total", align: "end", render: (c) => fmt(c.total) }, { key: "status", render: (c) => <Status value={c.status} /> }]} />
        </Card>
      </div>
      {canPay && (
        <Card title={t("recordPayment")} className="mt-4">
          <Form form="invoicePayment" options={{ bankAccounts: banks }} defaults={{ customerId: inv.customer!.id, allocations: [{ invoiceId: inv.id }], amount: inv.balance, method: "BANK_TRANSFER" }} columns={3} />
        </Card>
      )}
      {canCredit && (
        <details className="mt-4 rounded-lg border border-line bg-paper p-4">
          <summary className="cursor-pointer text-sm font-medium">{t("issueCreditNote")}</summary>
          <p className="mt-2 text-xs text-muted">{t("creditNoteHelp")}</p>
          <div className="mt-4">
            <Form form="creditNote" id={inv.id} options={{ warehouses: w }} defaults={{ lines: inv.lines.map((l) => ({ invoiceLineId: l.id, label: `${l.description} (${Number(l.quantity)})`, quantity: "" })) }} />
          </div>
        </details>
      )}
    </>
  );
}
