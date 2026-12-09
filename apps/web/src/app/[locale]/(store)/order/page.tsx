import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderLookupForm } from "@/components/forms";
import { Alert } from "@/components/ui";
import { one, type SearchParams } from "@/lib/me";
import { alternates } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "order" });
  return { title: t("lookupTitle"), alternates: alternates(locale, "/order") };
}

export default async function TrackOrder({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("order");
  const missing = one((await searchParams).missing);
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
      <h1 className="text-center font-heading text-4xl font-semibold">{t("lookupTitle")}</h1>
      <p className="mt-2 text-center text-sm text-muted">{t("lookupText")}</p>
      <div className="mt-8 space-y-4 rounded-sm border border-line bg-paper p-6 sm:p-8">
        {missing && <Alert tone="neutral">{t("missing")}</Alert>}
        <OrderLookupForm />
      </div>
    </div>
  );
}
