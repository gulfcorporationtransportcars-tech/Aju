import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { Totals } from "../Totals";
import { type CustomerLabel, type DocLine, lineLabel } from "../types";

interface OrderDetail {
  id: string;
  number: string;
  channel: string;
  status: string;
  paymentStatus: string;
  orderDate: string;
  requiredBy: string | null;
  currencyCode: string;
  subtotal: string;
  discount: string;
  shippingFee: string;
  vatAmount: string;
  total: string;
  totalAed: string;
  notes: string | null;
  quotationId: string | null;
  customer: CustomerLabel | null;
  // online shop orders have a shopper instead of a business customer
  retailCustomer: { firstName: string; lastName: string | null; email: string; phone: string | null } | null;
  salesperson: { fullName: string } | null;
  lines: DocLine[];
  deliveryNotes: { id: string; number: string; deliveredOn: string; receivedBy: string | null; lines: { quantity: number }[] }[];
  invoices: { id: string; number: string; status: string; totalAed: string }[];
}

export default async function OrderPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const o = await loadOr404(locale, () => api<OrderDetail>(`/sales/orders/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "sales:manage");
  const deliver = hasPermission(me.permissions, "delivery:manage") && ["CONFIRMED", "PICKING", "PACKED", "PARTIALLY_DELIVERED"].includes(o.status);
  const isManager = hasPermission(me.permissions, "*");
  const fmt = (v: string) => aed(v, locale);
  const open = o.lines.filter((l) => l.quantity > (l.deliveredQty ?? 0));
  return (
    <>
      <BackLink href="/sales" />
      <PageTitle
        title={o.number}
        subtitle={o.customer?.companyName ?? (o.retailCustomer ? `${o.retailCustomer.firstName} ${o.retailCustomer.lastName ?? ""}`.trim() : undefined)}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Status value={o.status} />
            {manage && o.status === "DRAFT" && <ActionButton action="orderConfirm" id={o.id} />}
            {isManager && o.status === "DRAFT" && <ActionButton action="orderConfirmOverride" id={o.id} />}
            {deliver && <ActionButton action="orderDeliverAll" id={o.id} />}
            {manage && o.status === "DELIVERED" && <ActionButton action="orderInvoice" id={o.id} />}
            {manage && ["DRAFT", "PENDING_APPROVAL", "CONFIRMED", "PICKING", "PACKED"].includes(o.status) && <ActionButton action="orderCancel" id={o.id} />}
          </div>
        }
      />
      {o.status === "PENDING_APPROVAL" && <p className="mb-4 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{t("belowMinWaiting")}</p>}
      <Card>
        <Details
          columns={4}
          items={[
            ["customerId", o.customer ? <Link key="c" href={`/crm/${o.customer.id}`} className="text-gold-ink hover:underline">{o.customer.companyName}</Link> : o.retailCustomer ? <span key="c">{`${o.retailCustomer.firstName} ${o.retailCustomer.lastName ?? ""}`.trim()} · <span dir="ltr">{o.retailCustomer.email}</span></span> : null],
            ["orderDate", date(o.orderDate, locale)],
            ["requiredBy", o.requiredBy ? date(o.requiredBy, locale) : null],
            ["channel", <EnumText key="ch" value={o.channel} />],
            ["salespersonId", o.salesperson?.fullName ?? null],
            // Payment status is tracked on online-store orders; wholesale orders are paid through their invoices
            ["paymentStatus", o.channel === "WEB_STORE" ? <Status key="p" value={o.paymentStatus} /> : undefined],
            ["notes", o.notes],
          ]}
        />
      </Card>
      <Card title={t("lines")} className="mt-4">
        <DataTable
          rows={o.lines}
          columns={[
            { key: "product", render: (l) => lineLabel(l) },
            { key: "quantity", align: "end" },
            { key: "deliveredQty", align: "end" },
            { key: "unitPrice", align: "end", render: (l) => fmt(l.unitPrice) },
            { key: "discountPct", align: "end", render: (l) => (Number(l.discountPct) ? `${Number(l.discountPct)}%` : "—") },
            { key: "lineTotal", align: "end", render: (l) => fmt(l.lineTotal) },
            ...(o.lines.some((l) => l.belowMinPrice) ? [{ key: "flag", render: (l: DocLine) => (l.belowMinPrice ? <StatusPill tone="warning" label={tf("belowMinPrice")} /> : "") }] : []),
          ]}
        />
        <Totals fmt={fmt} rows={[["subtotal", o.subtotal], ["shippingFee", Number(o.shippingFee) ? o.shippingFee : null], ["vatAmount", o.vatAmount], ["total", o.total]]} />
      </Card>
      {deliver && open.length > 0 && (
        <details className="mt-4 rounded-lg border border-line bg-paper p-4">
          <summary className="cursor-pointer text-sm font-medium">{t("partDelivery")}</summary>
          <div className="mt-4">
            <Form form="orderDeliverPart" id={o.id} defaults={{ lines: open.map((l) => ({ lineId: l.id, label: `${lineLabel(l)} (${l.quantity - (l.deliveredQty ?? 0)})`, quantity: "" })) }} />
          </div>
        </details>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("deliveryNotes")}>
          <DataTable rows={o.deliveryNotes} columns={[{ key: "number" }, { key: "deliveredOn", render: (d) => date(d.deliveredOn, locale) }, { key: "quantity", align: "end", render: (d) => d.lines.reduce((a, l) => a + l.quantity, 0) }, { key: "receivedBy", render: (d) => d.receivedBy ?? "—" }]} />
        </Card>
        <Card
          title={t("invoices")}
          action={["CONFIRMED", "PARTIALLY_DELIVERED", "DELIVERED", "INVOICED"].includes(o.status) ? <Link href={`/shipping/new?salesOrderId=${o.id}`} className="text-xs text-gold-ink hover:underline">+ {t("newShipment")}</Link> : undefined}
        >
          <DataTable rows={o.invoices} href={(i) => `/sales/invoices/${i.id}`} columns={[{ key: "number" }, { key: "totalAed", align: "end", render: (i) => fmt(i.totalAed) }, { key: "status", render: (i) => <Status value={i.status} /> }]} />
        </Card>
      </div>
    </>
  );
}
