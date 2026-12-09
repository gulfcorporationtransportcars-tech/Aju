import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { DataTable } from "@/components/list";
import { Card, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { warehouses } from "@/lib/options";
import { Totals } from "../../Totals";
import { type CustomerLabel, type DocLine, lineLabel } from "../../types";

interface QuotationDetail {
  id: string;
  number: string;
  status: string;
  issueDate: string;
  validUntil: string | null;
  subtotal: string;
  discount: string;
  vatAmount: string;
  total: string;
  terms: string | null;
  notes: string | null;
  customer: CustomerLabel;
  createdBy: { fullName: string } | null;
  salesOrder: { id: string; number: string } | null;
  lines: DocLine[];
}

export default async function QuotationPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const qt = await loadOr404(locale, () => api<QuotationDetail>(`/sales/quotations/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "sales:manage");
  const fmt = (v: string) => aed(v, locale);
  const canConvert = manage && ["SENT", "ACCEPTED"].includes(qt.status);
  return (
    <>
      <BackLink href="/sales/quotations" />
      <PageTitle
        title={qt.number}
        subtitle={qt.customer.companyName}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Status value={qt.status} />
            <a href={`/api/files/pdf/quotation/${qt.id}?lang=${locale}`} className="rounded-md border border-line bg-paper px-3 py-2 text-sm hover:border-gold-deep">PDF</a>
            {manage && qt.status === "DRAFT" && <ActionButton action="quotationSend" id={qt.id} />}
            {manage && qt.status === "SENT" && <ActionButton action="quotationAccept" id={qt.id} />}
            {canConvert && <ActionButton action="quotationConvert" id={qt.id} options={{ warehouses: await warehouses() }} />}
          </div>
        }
      />
      {qt.status === "PENDING_APPROVAL" && <p className="mb-4 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{t("belowMinWaiting")}</p>}
      {qt.salesOrder && (
        <p className="mb-4 rounded-md bg-good-bg px-3 py-2 text-sm text-good">
          ✓ {t("convertedTo")}{" "}
          <Link href={`/sales/${qt.salesOrder.id}`} className="font-medium underline">
            {qt.salesOrder.number}
          </Link>
        </p>
      )}
      <Card>
        <Details
          columns={4}
          items={[
            ["customerId", qt.customer.companyName],
            ["issueDate", date(qt.issueDate, locale)],
            ["validUntil", qt.validUntil ? date(qt.validUntil, locale) : null],
            ["createdBy", qt.createdBy?.fullName ?? null],
            ["terms", qt.terms],
            ["notes", qt.notes],
          ]}
        />
      </Card>
      <Card title={t("lines")} className="mt-4">
        <DataTable
          rows={qt.lines}
          columns={[
            { key: "product", render: (l) => lineLabel(l) },
            { key: "quantity", align: "end" },
            { key: "unitPrice", align: "end", render: (l) => fmt(l.unitPrice) },
            { key: "discountPct", align: "end", render: (l) => (Number(l.discountPct) ? `${Number(l.discountPct)}%` : "—") },
            { key: "lineTotal", align: "end", render: (l) => fmt(l.lineTotal) },
            ...(qt.lines.some((l) => l.belowMinPrice) ? [{ key: "flag", render: (l: DocLine) => (l.belowMinPrice ? <StatusPill tone="warning" label={tf("belowMinPrice")} /> : "") }] : []),
          ]}
        />
        <Totals fmt={fmt} rows={[["subtotal", qt.subtotal], ["vatAmount", qt.vatAmount], ["total", qt.total]]} />
      </Card>
    </>
  );
}
