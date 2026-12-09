import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { aed, date } from "@/lib/format";
import { nameIn } from "@/lib/seo";
import type { ShopperOrder } from "@/lib/types";
import { StatusPill, toneOf } from "../ui";

/** One shop order as the shopper sees it. Line amounts are shown with VAT, as on the shelf. */
export async function OrderView({ order }: { order: ShopperOrder }) {
  const t = await getTranslations("order");
  const ts = await getTranslations("orderStatus");
  const te = await getTranslations("e");
  const tp = await getTranslations("product");
  const tem = await getTranslations("emirate");
  const tc = await getTranslations("cart");
  const locale = await getLocale();
  const fmt = (v: string | number) => aed(v, locale);
  const incl = (net: string, vatRate: string) => Number(net) * (1 + Number(vatRate) / 100);
  const a = order.shippingAddress ?? {};
  // The order keeps amounts without VAT; the shopper paid shelf prices with 5% VAT in them
  const discountIncl = (Number(order.discount) * 1.05).toFixed(2);
  const shippingIncl = (Number(order.shippingFee) * 1.05).toFixed(2);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">{t("status")}:</span>
        <StatusPill tone={toneOf(order.status)} label={ts.has(order.status) ? ts(order.status) : order.status} />
        <span className="ms-3 text-muted">{t("payment")}:</span>
        <StatusPill tone={order.isCashOnDelivery && order.paymentStatus === "UNPAID" ? "neutral" : toneOf(order.paymentStatus)} label={order.isCashOnDelivery && order.paymentStatus === "UNPAID" ? te("CASH_ON_DELIVERY") : te.has(order.paymentStatus) ? te(order.paymentStatus) : order.paymentStatus} />
      </div>
      <p className="text-sm text-muted">{t("placed", { date: date(order.orderDate, locale, "long") })}</p>
      <section aria-labelledby="items">
        <h2 id="items" className="font-heading text-2xl font-semibold">{t("items")}</h2>
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {order.lines.map((l) => (
            <li key={l.variant.id} className="flex justify-between gap-4 py-3 text-sm">
              <span className="min-w-0">
                <Link href={`/product/${l.variant.product.slug}`} className="hover:underline">
                  {l.variant.product.brand.name} {nameIn(locale, l.variant.product.nameEn, l.variant.product.nameAr)}
                </Link>
                <span className="block text-muted">
                  {l.quantity} × {l.variant.sizeMl ? tp("sizeMl", { size: l.variant.sizeMl }) : l.variant.sku}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{fmt(l.quantity * Math.round(incl(l.unitPrice, l.vatRate) * 100) / 100)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 text-sm tabular-nums">
          {Number(order.discount) > 0 && (
            <div className="flex justify-between text-good">
              <dt>{tc("discount", { code: order.coupon?.code ?? "" })}</dt>
              <dd>−{fmt(discountIncl)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt>{tc("shipping")}</dt>
            <dd>{Number(order.shippingFee) > 0 ? fmt(shippingIncl) : tc("free")}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
            <dt>{tc("total")}</dt>
            <dd>{fmt(order.total)}</dd>
          </div>
          <div className="text-xs text-muted">{tc("vatIncluded", { amount: fmt(order.vatAmount) })}</div>
        </dl>
      </section>
      <section aria-labelledby="deliver" className="text-sm">
        <h2 id="deliver" className="font-heading text-2xl font-semibold">{t("deliverTo")}</h2>
        <address className="mt-2 not-italic leading-relaxed">
          {a.name && <span className="block">{a.name}</span>}
          {[a.line1, a.line2].filter(Boolean).join(", ")}
          <span className="block">{[a.area, a.city, a.emirate ? (tem.has(a.emirate) ? tem(a.emirate) : a.emirate) : null].filter(Boolean).join(", ")}</span>
          {a.phone && (
            <span className="block" dir="ltr">
              {a.phone}
            </span>
          )}
        </address>
        {order.giftWrap && (
          <p className="mt-3">
            🎁 {t("giftWrapped")}
            {order.giftMessage && <span className="block italic text-muted">“{order.giftMessage}”</span>}
          </p>
        )}
      </section>
    </div>
  );
}
