import { getTranslations } from "next-intl/server";
import { Card, PageTitle, StatusPill, Table, toneOf } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date, number } from "@/lib/format";
import { load, portalPage } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("bookingsTitle") };
}

interface Booking {
  id: string;
  status: string;
  startsAt: string;
  endsAt: string;
  priceAed: string;
  impressions: number;
  clicks: number;
  slot: { name: string; type: string };
}

export default async function Bookings({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/bookings");
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const list = await load(locale, () => api<Booking[]>("/portal/client/bookings"));
  return (
    <>
      <PageTitle title={t("bookingsTitle")} />
      <Card>
        <Table
          empty={t("noBookings")}
          head={[{ label: t("placement") }, { label: t("dates") }, { label: t("status") }, { label: t("impressions"), end: true }, { label: t("clicks"), end: true }, { label: t("price"), end: true }]}
          rows={list.map((b) => ({
            key: b.id,
            cells: [
              <span key="p">{b.slot.name}<span className="block text-xs text-muted">{te.has(b.slot.type) ? te(b.slot.type) : b.slot.type}</span></span>,
              t("period", { start: date(b.startsAt, locale), end: date(b.endsAt, locale) }),
              <StatusPill key="s" tone={toneOf(b.status)} label={te.has(b.status) ? te(b.status) : b.status} />,
              number(b.impressions, locale),
              number(b.clicks, locale),
              aed(b.priceAed, locale),
            ],
          }))}
        />
      </Card>
    </>
  );
}
