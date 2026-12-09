import { getTranslations } from "next-intl/server";
import { OrderView } from "@/components/store/OrderView";
import { PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { load, portalPage } from "@/lib/me";
import type { ShopperOrder } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; number: string }> }) {
  const { locale, number } = await params;
  const t = await getTranslations({ locale, namespace: "account" });
  return { title: t("order", { number: decodeURIComponent(number) }), robots: { index: false } };
}

export default async function AccountOrder({ params }: { params: Promise<{ locale: string; number: string }> }) {
  const { number } = await params;
  const { locale } = await portalPage(params, "RETAIL_CUSTOMER", `/account/orders/${number}`);
  const t = await getTranslations("account");
  const tc = await getTranslations("common");
  const order = await load(locale, () => api<ShopperOrder>(`/store/account/orders/${encodeURIComponent(decodeURIComponent(number))}`));
  return (
    <div className="mx-auto max-w-2xl px-4 pt-10 sm:px-6">
      <Link href="/account" className="text-sm text-muted hover:underline">
        <span aria-hidden className="inline-block rtl:rotate-180">←</span> {tc("back")}
      </Link>
      <div className="mt-3">
        <PageTitle title={t("order", { number: order.number })} />
      </div>
      <div className="rounded-sm border border-line bg-paper p-5 sm:p-6">
        <OrderView order={order} />
      </div>
    </div>
  );
}
