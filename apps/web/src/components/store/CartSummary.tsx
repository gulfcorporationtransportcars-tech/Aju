import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { RETAIL_SHIPPING } from "@luxora/shared";
import { aed } from "@/lib/format";
import type { Cart } from "@/lib/types";

/** Items, discount, delivery and total (VAT included), used on the bag and checkout pages. */
export async function CartSummary({ cart, children }: { cart: Cart; children?: ReactNode }) {
  const t = await getTranslations("cart");
  const locale = await getLocale();
  const fmt = (v: string) => aed(v, locale);
  const toFree = Number(RETAIL_SHIPPING.freeFromAed) - (Number(cart.totals.itemsAed) - Number(cart.totals.discountAed));
  const row = "flex justify-between gap-3 py-1.5";
  return (
    <section aria-labelledby="summary" className="rounded-sm border border-line bg-paper p-5">
      <h2 id="summary" className="font-heading text-2xl font-semibold">{t("summary")}</h2>
      <dl className="mt-3 text-sm tabular-nums">
        <div className={row}>
          <dt>{t("items")}</dt>
          <dd>{fmt(cart.totals.itemsAed)}</dd>
        </div>
        {Number(cart.totals.discountAed) > 0 && (
          <div className={`${row} text-good`}>
            <dt>{t("discount", { code: cart.coupon?.code ?? "" })}</dt>
            <dd>−{fmt(cart.totals.discountAed)}</dd>
          </div>
        )}
        <div className={row}>
          <dt>{t("shipping")}</dt>
          <dd>{Number(cart.totals.shippingAed) > 0 ? fmt(cart.totals.shippingAed) : t("free")}</dd>
        </div>
        <div className={`${row} mt-2 border-t border-line pt-3 text-base font-semibold`}>
          <dt>{t("total")}</dt>
          <dd data-testid="total">{fmt(cart.totals.totalAed)}</dd>
        </div>
        <div className="text-xs text-muted">{t("vatIncluded", { amount: fmt(cart.totals.vatIncludedAed) })}</div>
      </dl>
      {Number(cart.totals.shippingAed) > 0 && toFree > 0 && <p className="mt-3 rounded-sm bg-sand px-3 py-2 text-xs">{t("freeHint", { amount: aed(toFree.toFixed(2), locale) })}</p>}
      {children && <div className="mt-4 space-y-3">{children}</div>}
    </section>
  );
}

/** The API's coupon reasons, in the shopper's language. */
export function couponMessage(reason: string, t: (k: string, v?: Record<string, string>) => string, locale: string): string {
  const min = reason.match(/Minimum order is AED ([\d.]+)/);
  if (min) return t("couponMin", { amount: aed(min[1], locale) });
  if (/not found/i.test(reason)) return t("couponNotFound");
  if (/not active/i.test(reason)) return t("couponNotActive");
  if (/trade/i.test(reason)) return t("couponTrade");
  if (/used/i.test(reason)) return t("couponUsed");
  if (reason === "tooMany") return t("couponTooMany");
  return t("couponOther");
}
