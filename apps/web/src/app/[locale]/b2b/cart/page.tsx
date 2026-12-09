import { getTranslations } from "next-intl/server";
import { PlaceTradeOrder } from "@/components/portal/TradeForms";
import { Alert, btn, Card, Empty, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { clearTradeCart, setTradeLine } from "@/lib/actions/b2b";
import { aed } from "@/lib/format";
import { load, one, portalPage, type SearchParams } from "@/lib/me";
import type { B2bCart } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("cartTitle") };
}

export default async function TradeCart({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await portalPage(params, "B2B_CUSTOMER", "/b2b/cart");
  const sp = await searchParams;
  const t = await getTranslations("b2b");
  const cart = await load(locale, () => api<B2bCart>("/portal/b2b/cart"));
  const fmt = (v: string) => aed(v, locale);
  const reordered = one(sp.reordered);
  const skipped = Number(one(sp.skipped) ?? 0);
  const added = one(sp.added);
  return (
    <>
      <PageTitle title={t("cartTitle")} />
      <div className="mb-4 space-y-2">
        {reordered != null && <Alert tone="good">{t("reordered", { added: Number(reordered) })}{skipped > 0 && ` ${t("skipped", { count: skipped })}`}</Alert>}
        {added && <Alert tone="good">{t("added", { count: Number(added) })}</Alert>}
      </div>
      {cart.lines.length === 0 ? (
        <Card>
          <Empty>{t("cartEmpty")}</Empty>
          <p className="text-center">
            <Link href="/b2b" className={btn.small}>{t("navCatalogue")}</Link>{" "}
            <Link href="/b2b/quick-order" className={btn.small}>{t("navQuick")}</Link>
          </p>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <Card>
            <ul className="divide-y divide-line">
              {cart.lines.map((l) => {
                const i = l.item;
                const name = i ? `${i.brand} ${locale === "ar" && i.nameAr ? i.nameAr : i.nameEn}${i.sizeMl ? ` ${i.sizeMl} ml` : ""}` : l.variantId;
                return (
                  <li key={l.variantId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="font-medium">{name}</p>
                      {i && <p className="text-xs text-muted" dir="ltr">{i.sku} · {fmt(i.yourPriceAed)}</p>}
                      {l.problem && <p className="text-xs text-danger">{t(l.problem)}{i && l.problem === "NOT_ENOUGH" ? ` (${t("available")}: ${i.available})` : ""}</p>}
                    </div>
                    <form action={setTradeLine} className="flex items-center gap-2">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="variantId" value={l.variantId} />
                      <label className="sr-only" htmlFor={`cq-${l.variantId}`}>{t("qty")} {name}</label>
                      <input id={`cq-${l.variantId}`} name="quantity" type="number" min={0} inputMode="numeric" defaultValue={l.quantity} className="w-20 rounded-sm border border-line bg-paper px-2 py-1.5" dir="ltr" />
                      <button type="submit" className={btn.small}>{t("update")}</button>
                    </form>
                    <p className="w-28 text-end font-medium tabular-nums">{fmt(l.lineTotalAed)}</p>
                    <form action={setTradeLine}>
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="variantId" value={l.variantId} />
                      <input type="hidden" name="quantity" value="0" />
                      <button type="submit" className={btn.quiet} aria-label={`${t("remove")} ${name}`}>{t("remove")}</button>
                    </form>
                  </li>
                );
              })}
            </ul>
            <form action={clearTradeCart} className="mt-3 text-end">
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className={btn.quiet}>{t("clear")}</button>
            </form>
          </Card>
          <div className="space-y-4">
            <Card>
              <dl className="space-y-1 text-sm tabular-nums">
                <div className="flex justify-between"><dt>{t("subtotal")}</dt><dd>{fmt(cart.totals.subtotalAed)}</dd></div>
                <div className="flex justify-between"><dt>{t("vat")}</dt><dd>{fmt(cart.totals.vatAed)}</dd></div>
                <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><dt>{t("total")}</dt><dd data-testid="trade-total">{fmt(cart.totals.totalAed)}</dd></div>
              </dl>
              {cart.credit && (
                <p className={`mt-3 text-xs ${Number(cart.credit.availableAed) < Number(cart.totals.totalAed) ? "text-danger" : "text-muted"}`}>
                  {t("creditAvailable")}: {fmt(cart.credit.availableAed)}
                  <br />
                  {t("afterOrder", { amount: fmt((Number(cart.credit.availableAed) - Number(cart.totals.totalAed)).toFixed(2)) })}
                </p>
              )}
            </Card>
            <Card>
              <PlaceTradeOrder disabled={!cart.canOrder} />
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
