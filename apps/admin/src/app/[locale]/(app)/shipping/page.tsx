import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { SHIPMENT_STATUSES } from "@/lib/forms/modules/company";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface Shipment {
  id: string;
  number: string;
  mode: string;
  carrier: string | null;
  trackingNo: string | null;
  status: string;
  destinationCountryCode: string;
  createdAt: string;
  customer: { companyName: string } | null;
  salesOrder: { number: string } | null;
}

export default async function ShipmentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = (SHIPMENT_STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status : undefined;
  const data = await load(locale, () => api<Page<Shipment>>("/shipping/shipments", { query: { ...q, status } }));
  const regions = new Intl.DisplayNames([locale], { type: "region" });
  return (
    <>
      <PageTitle title={t("shipping")} />
      <ModuleNav module="shipping" active="shipments" />
      <Toolbar base="/shipping" query={sp} filters={[{ name: "status", label: tf("status"), options: SHIPMENT_STATUSES.map((v) => ({ value: v, label: te(v) })) }]}>
        {hasPermission(me.permissions, "shipping:manage") && <NewButton href="/shipping/new" label={t("newShipment")} />}
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(s) => `/shipping/${s.id}`}
        columns={[
          { key: "number", render: (s) => <span dir="ltr">{s.number}</span> },
          { key: "customerId", render: (s) => s.customer?.companyName ?? "—" },
          { key: "salesOrderId", render: (s) => s.salesOrder?.number ?? "—", wideOnly: true },
          { key: "mode", render: (s) => <EnumText value={s.mode} /> },
          { key: "carrier", render: (s) => [s.carrier, s.trackingNo].filter(Boolean).join(" · ") || "—", wideOnly: true },
          { key: "destinationCountryCode", render: (s) => regions.of(s.destinationCountryCode) ?? s.destinationCountryCode },
          { key: "createdAt", render: (s) => date(s.createdAt, locale), wideOnly: true },
          { key: "status", render: (s) => <Status value={s.status} /> },
        ]}
      />
      <Pager base="/shipping" query={sp} {...q} total={data.total} />
    </>
  );
}
