import { getTranslations } from "next-intl/server";
import { Card, PageTitle, StatusPill, Table, toneOf } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { reorder } from "@/lib/actions/b2b";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { B2bOrder, Page } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("ordersTitle") };
}

export default async function TradeOrders({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "B2B_CUSTOMER", "/b2b/orders");
  const t = await getTranslations("b2b");
  const te = await getTranslations("e");
  const orders = await load(locale, () => api<Page<B2bOrder>>("/portal/b2b/orders", { query: { pageSize: 100 } }));
  return (
    <>
      <PageTitle title={t("ordersTitle")} />
      <Card>
        <Table
          empty={t("noOrders")}
          head={[{ label: t("number") }, { label: t("date") }, { label: t("status") }, { label: t("lines"), end: true }, { label: t("total"), end: true }, { label: t("reorder"), end: true }]}
          rows={orders.items.map((o) => ({
            key: o.id,
            cells: [
              <Link key="n" href={`/b2b/orders/${o.id}`} className="font-medium underline-offset-4 hover:underline" dir="ltr">
                {o.number}
              </Link>,
              date(o.orderDate, locale),
              <StatusPill key="s" tone={toneOf(o.status)} label={te.has(o.status) ? te(o.status) : o.status} />,
              o._count?.lines ?? "",
              <span key="t" className="tabular-nums">{aed(o.total, locale)}</span>,
              <form key="r" action={reorder}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="orderId" value={o.id} />
                <button type="submit" className="text-sm underline underline-offset-4" aria-label={`${t("reorder")} ${o.number}`}>
                  {t("reorder")}
                </button>
              </form>,
            ],
          }))}
        />
      </Card>
    </>
  );
}
