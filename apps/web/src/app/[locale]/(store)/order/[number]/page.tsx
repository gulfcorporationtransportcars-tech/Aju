import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { OrderView } from "@/components/store/OrderView";
import { Alert } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { getMe } from "@/lib/me";
import { LAST_ORDER_COOKIE } from "@/lib/session";
import type { ShopperOrder } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "order" });
  return { title: t("thanks"), robots: { index: false } };
}

/**
 * Order confirmation. A guest can only see the order placed (or looked up) in this browser:
 * the number and email are kept in an httpOnly cookie and both must match in the API.
 */
export default async function OrderPage({ params }: { params: Promise<{ locale: string; number: string }> }) {
  const { locale, number: raw } = await params;
  setRequestLocale(locale);
  const number = decodeURIComponent(raw);
  const t = await getTranslations("order");
  const [saved, me] = await Promise.all([cookies().then((c) => c.get(LAST_ORDER_COOKIE)?.value), getMe()]);
  const [savedNumber, savedEmail] = (saved ?? "").split("|");
  let order: ShopperOrder | null = null;
  if (savedNumber === number && savedEmail) order = await api<ShopperOrder>("/store/orders/lookup", { token: "", query: { number, email: savedEmail } }).catch(() => null);
  if (!order && me?.type === "RETAIL_CUSTOMER") order = await api<ShopperOrder>(`/store/account/orders/${encodeURIComponent(number)}`).catch(() => null);
  if (!order) redirect(`/${locale}/order?missing=1`);

  const paid = order.paymentStatus === "PAID";
  const awaitingCard = !order.isCashOnDelivery && !paid && order.status !== "CANCELLED";
  return (
    <div className="mx-auto max-w-2xl px-4 pt-10 sm:px-6 sm:pt-14">
      <p className="text-xs uppercase tracking-[0.3em] text-gold-ink">LUXORA</p>
      <h1 className="mt-2 font-heading text-4xl font-semibold sm:text-5xl">{t("thanks")}</h1>
      <p className="mt-3 text-lg" data-testid="confirmation">
        {t("confirmed", { number: order.number })}
      </p>
      <div className="mt-4 space-y-2">
        {order.isCashOnDelivery && <Alert tone="neutral">{t("codNote", { amount: aed(order.total, locale) })}</Alert>}
        {paid && <Alert tone="good">{t("paidNote")}</Alert>}
        {awaitingCard && <Alert tone="warning">{t("awaitingPayment")}</Alert>}
        <p className="text-sm text-muted">{t("keep")}</p>
      </div>
      <div className="mt-8 rounded-sm border border-line bg-paper p-5 sm:p-6">
        <OrderView order={order} />
      </div>
      {!me && (
        <p className="mt-6 text-sm">
          <Link href="/account/signup" className="underline underline-offset-4">
            {t("createAccount")}
          </Link>
        </p>
      )}
    </div>
  );
}
