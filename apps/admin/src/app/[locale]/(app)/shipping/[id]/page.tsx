import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api, ApiError } from "@/lib/api";
import { aed, date, dateTime } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";

const NEXT: Record<string, string[]> = {
  PENDING: ["PICKED_UP", "IN_TRANSIT", "FAILED"],
  PICKED_UP: ["IN_TRANSIT", "CUSTOMS", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"],
  IN_TRANSIT: ["IN_TRANSIT", "CUSTOMS", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"],
  CUSTOMS: ["CUSTOMS", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "FAILED"],
  FAILED: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "RETURNED"],
  DELIVERED: [],
  RETURNED: [],
};

interface ShipmentDetail {
  id: string;
  number: string;
  mode: string;
  carrier: string | null;
  trackingNo: string | null;
  status: string;
  destinationCountryCode: string;
  incoterm: string | null;
  packages: number;
  grossWeightKg: string | null;
  shippingCostAed: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  events: { id: string; status: string; location: string | null; note: string | null; occurredAt: string }[];
  documents: { id: string; type: string; title: string }[];
  customer: { id: string; companyName: string } | null;
  salesOrder: { id: string; number: string } | null;
}
interface ExportPack {
  exporter: { name: string; address: string; licenceNo: string; phone: string; trn: string | null };
  consignee: { name: string; address: string | null; city: string | null; country: string; phone: string | null } | null;
  commercialInvoice: { number: string; date: string; currency: string; total: string; lines: { description: string; hsCode: string; quantity: string; unitPrice: string; lineTotal: string }[] } | null;
  packingList: { sku: string; description: string; batchNo: string | null; expiresOn: string | null; quantity: number; countryOfOrigin: string | null; hsCode: string }[];
  totalUnits: number;
  notes: string[];
}

export default async function ShipmentPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const te = await getTranslations("e");
  const s = await loadOr404(locale, () => api<ShipmentDetail>(`/shipping/shipments/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "shipping:manage");
  const isExport = s.destinationCountryCode !== "AE" && !!s.salesOrder;
  const pack = isExport ? await api<ExportPack>(`/shipping/shipments/${encodeURIComponent(id)}/export-pack`).catch((e) => (e instanceof ApiError ? null : Promise.reject(e))) : null;
  const regions = new Intl.DisplayNames([locale], { type: "region" });
  const next = NEXT[s.status] ?? [];
  return (
    <>
      <BackLink href="/shipping" />
      <PageTitle title={s.number} subtitle={s.customer?.companyName} actions={<Status value={s.status} />} />
      <Card>
        <Details
          columns={4}
          items={[
            ["mode", <EnumText key="m" value={s.mode} />],
            ["carrier", s.carrier],
            ["trackingNo", s.trackingNo ? <span dir="ltr">{s.trackingNo}</span> : null],
            ["destinationCountryCode", regions.of(s.destinationCountryCode) ?? s.destinationCountryCode],
            ["salesOrderId", s.salesOrder ? <Link key="o" href={`/sales/${s.salesOrder.id}`} className="text-gold-ink hover:underline">{s.salesOrder.number}</Link> : null],
            ["incoterm", s.incoterm],
            ["packages", s.packages],
            ["grossWeightKg", s.grossWeightKg ? `${Number(s.grossWeightKg)} kg` : null],
            ["shippingCostAed", s.shippingCostAed ? aed(s.shippingCostAed, locale) : null],
            ["shippedAt", s.shippedAt ? dateTime(s.shippedAt, locale) : null],
            ["deliveredAt", s.deliveredAt ? dateTime(s.deliveredAt, locale) : null],
          ]}
        />
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("tracking")}>
          <ol className="space-y-3 border-s-2 border-line ps-4">
            {s.events.map((e) => (
              <li key={e.id} className="relative">
                <span aria-hidden className="absolute -start-[1.4rem] top-1 size-2.5 rounded-full bg-gold-deep" />
                <p className="text-sm font-medium">{te.has(e.status) ? te(e.status) : e.status}</p>
                <p className="text-xs text-muted">{[dateTime(e.occurredAt, locale), e.location, e.note].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ol>
          {manage && next.length > 0 && (
            <div className="mt-4 border-t border-line pt-4">
              <Form form="shipmentEvent" id={s.id} options={{ nextStatuses: next.map((v) => ({ value: v, label: te(v) })) }} columns={1} compact />
            </div>
          )}
        </Card>
        <Card title={t("shippingDocuments")} subtitle={isExport ? t("exportEvidenceNote") : undefined} action={manage ? <Link href={`/company/documents/new?shipmentId=${s.id}&type=AIRWAY_BILL`} className="text-xs text-gold-ink hover:underline">+ {t("attachDocument")}</Link> : undefined}>
          <DataTable rows={s.documents} href={(d) => `/company/documents/${d.id}`} columns={[{ key: "title" }, { key: "type", render: (d) => <EnumText value={d.type} /> }]} />
        </Card>
      </div>
      {pack && (
        <Card title={t("exportPack")} subtitle={t("exportPackHelp")} className="mt-4">
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted">{t("exporter")}</p>
              <p>{pack.exporter.name}</p>
              <p className="text-muted">{pack.exporter.address}</p>
              <p className="text-muted">
                {pack.exporter.licenceNo} · {pack.exporter.phone}
              </p>
            </div>
            {pack.consignee && (
              <div>
                <p className="text-xs text-muted">{t("consignee")}</p>
                <p>{pack.consignee.name}</p>
                <p className="text-muted">{[pack.consignee.address, pack.consignee.city, pack.consignee.country].filter(Boolean).join(", ")}</p>
              </div>
            )}
          </div>
          <p className="mb-2 mt-4 text-sm font-medium">{t("packingList")}</p>
          <DataTable
            rows={pack.packingList.map((p, i) => ({ ...p, id: `${p.sku}-${i}` }))}
            columns={[
              { key: "description" },
              { key: "batchNo", render: (p) => p.batchNo ?? "—" },
              { key: "expiresOn", render: (p) => (p.expiresOn ? date(p.expiresOn, locale) : "—") },
              { key: "countryOfOrigin", render: (p) => p.countryOfOrigin ?? "—" },
              { key: "hsCode", render: (p) => <span dir="ltr">{p.hsCode}</span> },
              { key: "quantity", align: "end" },
            ]}
          />
          <ul className="mt-3 list-inside list-disc text-xs text-muted">
            {pack.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Card>
      )}
      {manage && (
        <details className="mt-4 rounded-lg border border-line bg-paper p-4">
          <summary className="cursor-pointer text-sm font-medium">{t("editShipment")}</summary>
          <div className="mt-4">
            <Form form="shipmentEdit" id={s.id} defaults={s as unknown as Record<string, unknown>} columns={3} />
          </div>
        </details>
      )}
    </>
  );
}
