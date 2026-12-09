import { getTranslations, setRequestLocale } from "next-intl/server";
import { UAE_EMIRATES } from "@luxora/shared";
import { CartSummary } from "@/components/store/CartSummary";
import { CheckoutForm, type CheckoutDefaults } from "@/components/store/CheckoutForm";
import { Alert, btn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { getMe, one, type SearchParams } from "@/lib/me";
import { nameIn } from "@/lib/seo";
import { getCart } from "@/lib/shop";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "checkout" });
  return { title: t("title"), robots: { index: false } };
}

interface Account {
  firstName: string;
  lastName: string | null;
  email: string;
  phone: string | null;
  addresses: { line1: string; line2: string | null; area: string | null; city: string; emirate: string | null }[];
}

export default async function Checkout({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("checkout");
  const tc = await getTranslations("cart");
  const tp = await getTranslations("product");
  const [cart, me] = await Promise.all([getCart(), getMe()]);

  if (cart.lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-heading text-4xl font-semibold">{t("title")}</h1>
        {one(sp.payment) === "failed" && <div className="mt-6"><Alert tone="danger">{t("paymentFailed")}</Alert></div>}
        <p className="mt-4 text-muted">{t("emptyBag")}</p>
        <Link href="/shop" className={`${btn.primary} mt-8`}>
          {tc("continue")}
        </Link>
      </div>
    );
  }

  let defaults: CheckoutDefaults = {};
  if (me?.type === "RETAIL_CUSTOMER") {
    const acc = await api<Account>("/store/account").catch(() => null);
    const a = acc?.addresses[0];
    defaults = { firstName: acc?.firstName, lastName: acc?.lastName ?? undefined, email: acc?.email, phone: acc?.phone ?? undefined, line1: a?.line1, line2: a?.line2 ?? undefined, area: a?.area ?? undefined, city: a?.city, emirate: a?.emirate ?? undefined };
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12">
      <h1 className="mb-6 font-heading text-4xl font-semibold">{t("title")}</h1>
      {one(sp.payment) === "failed" && <div className="mb-6"><Alert tone="danger">{t("paymentFailed")}</Alert></div>}
      {!me && (
        <p className="mb-6 text-sm">
          <Link href={`/login?next=${encodeURIComponent(`/${locale}/checkout`)}`} className="underline underline-offset-4">
            {t("haveAccount")}
          </Link>
        </p>
      )}
      <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <CheckoutForm emirates={[...UAE_EMIRATES]} defaults={defaults} signedInEmail={me?.type === "RETAIL_CUSTOMER" ? me.email : undefined} />
        <div className="space-y-4 lg:sticky lg:top-24 lg:order-last lg:self-start">
          <CartSummary cart={cart}>
            <ul className="divide-y divide-line border-t border-line text-sm">
              {cart.lines.map((l) => (
                <li key={l.variantId} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0">
                    {l.quantity} × {l.product.brand} {nameIn(locale, l.product.nameEn, l.product.nameAr)}
                    {l.sizeMl ? ` · ${tp("sizeMl", { size: l.sizeMl })}` : ""}
                  </span>
                  <span className="shrink-0 tabular-nums">{aed(l.lineTotalAed, locale)}</span>
                </li>
              ))}
            </ul>
            <Link href="/cart" className="block text-center text-sm text-muted underline-offset-4 hover:underline">
              {tc("title")}
            </Link>
          </CartSummary>
        </div>
      </div>
    </div>
  );
}
