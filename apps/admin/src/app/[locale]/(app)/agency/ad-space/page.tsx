import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage } from "@/lib/me";
import { adClients, adSlots, approvedCreatives, campaigns } from "@/lib/options";

interface Booking {
  id: string;
  status: string;
  startsAt: string;
  endsAt: string;
  priceAed: string;
  creativeId: string | null;
  invoiceId: string | null;
  slot: { name: string };
  adClient: { companyName: string } | null;
}

/** LUXORA's own ad space (store banners, newsletter, WhatsApp) sold to clients, with no double-booking. */
export default async function AdSpacePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const ta = await getTranslations("agency");
  const manage = hasPermission(me.permissions, "agency:manage");
  const [slots, bookings] = await Promise.all([
    load(locale, () => api<{ id: string; name: string; type: string; pricing: string; priceAed: string; maxConcurrent: number; isActive: boolean }[]>("/agency/slots")),
    load(locale, () => api<Booking[]>("/agency/bookings")),
  ]);
  const [s, c, camps, creatives] = manage ? await Promise.all([adSlots(), adClients(), campaigns(), approvedCreatives()]) : [[], [], [], []];
  return (
    <>
      <PageTitle title={t("agency")} subtitle={ta("adSpaceHelp")} />
      <ModuleNav module="agency" active="adSpace" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card title={ta("bookings")}>
          <DataTable
            rows={bookings}
            empty="—"
            columns={[
              { key: "slot", render: (b) => b.slot.name },
              { key: "client", render: (b) => b.adClient?.companyName ?? "LUXORA" },
              { key: "dates", render: (b) => `${date(b.startsAt, locale)} – ${date(b.endsAt, locale)}` },
              { key: "priceAed", align: "end", render: (b) => aed(b.priceAed, locale, { decimals: 0 }) },
              { key: "status", render: (b) => <Status value={b.status} /> },
              {
                key: "actions",
                render: (b) =>
                  manage && b.status === "HELD" ? (
                    <span className="flex flex-wrap gap-2">
                      {b.creativeId ? <ActionButton action="bookingConfirm" id={b.id} /> : null}
                      <ActionButton action="bookingCancel" id={b.id} />
                    </span>
                  ) : (
                    ""
                  ),
              },
            ]}
          />
          {manage &&
            bookings
              .filter((b) => b.status === "HELD" && !b.creativeId)
              .map((b) => (
                <details key={b.id} className="mt-3 rounded-lg border border-line p-3">
                  <summary className="cursor-pointer text-sm">
                    {ta("attachDesign")}: {b.slot.name} · {date(b.startsAt, locale)}
                  </summary>
                  <div className="mt-3 max-w-md">
                    <Form form="bookingCreative" id={b.id} options={{ approvedCreatives: creatives }} columns={1} compact />
                  </div>
                </details>
              ))}
        </Card>
        {manage && (
          <Card title={ta("newBooking")} subtitle={ta("newBookingHelp")}>
            <Form form="bookingCreate" options={{ slots: s, adClients: c, campaigns: camps }} columns={1} compact />
          </Card>
        )}
      </div>
      <Card title={ta("slots")} className="mt-4">
        <DataTable rows={slots} columns={[{ key: "name" }, { key: "type", render: (x) => <EnumText value={x.type} /> }, { key: "pricing", render: (x) => `${aed(x.priceAed, locale, { decimals: 0 })} · ${x.pricing.toLowerCase().replace(/_/g, " ")}` }, { key: "maxConcurrent", align: "end" }, { key: "status", render: (x) => <Status value={x.isActive ? "ACTIVE" : "INACTIVE"} /> }]} />
        {manage && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-gold-ink">+ {ta("newSlot")}</summary>
            <div className="mt-3">
              <Form form="slotCreate" defaults={{ pricing: "PER_WEEK", maxConcurrent: 1 }} columns={3} compact />
            </div>
          </details>
        )}
      </Card>
    </>
  );
}
