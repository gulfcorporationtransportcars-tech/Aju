import { getTranslations, setRequestLocale } from "next-intl/server";
import { Alert, btn } from "@/components/ui";
import { Wordmark } from "@/components/Wordmark";
import { api } from "@/lib/api";
import { finishMockPayment } from "@/lib/actions/shop";
import { aed } from "@/lib/format";
import { one, type SearchParams } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "pay" });
  return { title: t("title"), robots: { index: false } };
}

/**
 * The test card gateway (PAYMENT_PROVIDER=mock). A real gateway shows its own hosted page
 * instead and tells the API the result by webhook (Step 8).
 */
export default async function MockPay({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pay");
  const ref = one((await searchParams).ref) ?? "";
  const payment = /^mock_[A-Za-z0-9_-]{10,80}$/.test(ref)
    ? await api<{ orderNumber: string; amountAed: string; status: string }>(`/store/payments/mock/${ref}`, { token: "" }).catch(() => null)
    : null;
  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <div className="rounded-sm border border-line bg-paper p-6 text-center shadow-sm sm:p-8">
        <div className="mb-6 inline-block bg-noir px-4 py-2">
          <Wordmark className="text-xl" />
        </div>
        <h1 className="font-heading text-3xl font-semibold">{t("title")}</h1>
        <p className="mt-2 text-sm text-muted">{t("text")}</p>
        {!payment ? (
          <div className="mt-6"><Alert tone="danger">{t("notFound")}</Alert></div>
        ) : payment.status !== "INITIATED" ? (
          <div className="mt-6"><Alert tone="neutral">{t("done")}</Alert></div>
        ) : (
          <>
            <dl className="my-6 space-y-1">
              <dt className="text-xs uppercase tracking-wide text-muted">{t("order", { number: payment.orderNumber })}</dt>
              <dd className="font-heading text-4xl font-semibold tabular-nums">{aed(payment.amountAed, locale)}</dd>
            </dl>
            <form action={finishMockPayment} className="space-y-3">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="ref" value={ref} />
              <button type="submit" name="outcome" value="paid" className={`${btn.primary} w-full`}>
                {t("pay", { amount: aed(payment.amountAed, locale) })}
              </button>
              <button type="submit" name="outcome" value="failed" className={`${btn.quiet} w-full`}>
                {t("fail")}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
