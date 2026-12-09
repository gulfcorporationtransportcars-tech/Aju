import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProductImage } from "@/components/BottleArt";
import { CartSummary, couponMessage } from "@/components/store/CartSummary";
import { Alert, btn, input } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { applyCoupon, removeCoupon, updateBagLine } from "@/lib/actions/shop";
import { aed } from "@/lib/format";
import { one, type SearchParams } from "@/lib/me";
import { nameIn } from "@/lib/seo";
import { getCart } from "@/lib/shop";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "cart" });
  return { title: t("title"), robots: { index: false } };
}

export default async function CartPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("cart");
  const tp = await getTranslations("product");
  const te = await getTranslations("e");
  const tc = await getTranslations("common");
  const cart = await getCart();
  const problem = one(sp.problem);
  const couponError = one(sp.coupon);
  const problemText = problem === "OUT_OF_STOCK" ? tp("outOfStock") : problem === "NOT_ENOUGH" ? tp("notEnough", { count: Number(one(sp.count) ?? 0) }) : problem === "MAX_QTY" ? tp("maxQty", { count: Number(one(sp.count) ?? 10) }) : problem ? tc("error") : null;

  if (cart.lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-heading text-4xl font-semibold">{t("title")}</h1>
        <p className="mt-4 text-muted">{t("empty")}</p>
        <Link href="/shop" className={`${btn.primary} mt-8`}>
          {t("continue")}
        </Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12">
      <h1 className="mb-6 font-heading text-4xl font-semibold">{t("title")}</h1>
      {problemText && <div className="mb-4"><Alert tone="danger">{problemText}</Alert></div>}
      {!cart.canCheckout && <div className="mb-4"><Alert tone="warning">{t("fix")}</Alert></div>}
      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <ul className="divide-y divide-line border-y border-line" aria-label={t("items")}>
          {cart.lines.map((l) => {
            const name = nameIn(locale, l.product.nameEn, l.product.nameAr);
            return (
              <li key={l.variantId} className="grid grid-cols-[5.5rem_1fr] gap-4 py-5 sm:grid-cols-[7rem_1fr]">
                <Link href={`/product/${l.product.slug}`} className="block aspect-[4/5] overflow-hidden bg-sand">
                  <ProductImage url={l.product.image?.url} alt={name} seed={l.product.slug} />
                </Link>
                <div className="min-w-0">
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <p className="text-[0.7rem] uppercase tracking-[0.2em] text-muted">{l.product.brand}</p>
                      <Link href={`/product/${l.product.slug}`} className="font-heading text-xl hover:underline">
                        {name}
                      </Link>
                      <p className="text-sm text-muted">
                        {[l.sizeMl ? tp("sizeMl", { size: l.sizeMl }) : null, l.packType !== "RETAIL_BOX" && te.has(l.packType) ? te(l.packType) : null].filter(Boolean).join(" · ")} · {aed(l.unitPriceAed, locale)}
                      </p>
                    </div>
                    <p className="font-medium tabular-nums">{aed(l.lineTotalAed, locale)}</p>
                  </div>
                  {l.problem && (
                    <p className="mt-2 text-sm text-danger" role="alert">
                      {l.problem === "NOT_ENOUGH" ? t("NOT_ENOUGH", { count: l.available }) : t(l.problem)}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <form action={updateBagLine} className="flex items-center gap-2">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="variantId" value={l.variantId} />
                      <label className="sr-only" htmlFor={`q-${l.variantId}`}>
                        {t("qty")}
                      </label>
                      <select id={`q-${l.variantId}`} name="quantity" defaultValue={String(l.quantity)} className="rounded-sm border border-line bg-paper px-2 py-1.5 text-sm">
                        {Array.from({ length: Math.max(10, l.quantity) }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                      <button type="submit" className={btn.small}>
                        {t("update")}
                      </button>
                    </form>
                    <form action={updateBagLine}>
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="variantId" value={l.variantId} />
                      <input type="hidden" name="quantity" value="0" />
                      <button type="submit" className={btn.quiet}>
                        {t("remove")}
                      </button>
                    </form>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <CartSummary cart={cart}>
            {cart.coupon ? (
              <form action={removeCoupon} className="flex items-center justify-between gap-2 text-sm">
                <input type="hidden" name="locale" value={locale} />
                <span>
                  <span className="font-medium" dir="ltr">{cart.coupon.code}</span>
                  {!cart.coupon.valid && cart.coupon.reason && <span className="block text-danger">{couponMessage(cart.coupon.reason, t as never, locale)}</span>}
                </span>
                <button type="submit" className={btn.quiet}>
                  {t("removeCoupon")}
                </button>
              </form>
            ) : (
              <form action={applyCoupon} className="space-y-1">
                <input type="hidden" name="locale" value={locale} />
                <label htmlFor="coupon" className="text-sm font-medium">
                  {t("coupon")}
                </label>
                <div className="flex gap-2">
                  <input id="coupon" name="code" autoCapitalize="characters" dir="ltr" className={`${input} uppercase`} aria-describedby={couponError ? "coupon-error" : undefined} />
                  <button type="submit" className={btn.small}>
                    {t("apply")}
                  </button>
                </div>
                {couponError && (
                  <p id="coupon-error" role="alert" className="text-sm text-danger">
                    {couponMessage(couponError, t as never, locale)}
                  </p>
                )}
              </form>
            )}
            {cart.canCheckout ? (
              <Link href="/checkout" className={`${btn.primary} w-full uppercase tracking-[0.18em]`}>
                {t("checkout")}
              </Link>
            ) : (
              <span aria-disabled className={`${btn.primary} w-full cursor-not-allowed uppercase tracking-[0.18em] opacity-50`}>
                {t("checkout")}
              </span>
            )}
            <Link href="/shop" className="block text-center text-sm text-muted underline-offset-4 hover:underline">
              {t("continue")}
            </Link>
          </CartSummary>
        </div>
      </div>
    </div>
  );
}
