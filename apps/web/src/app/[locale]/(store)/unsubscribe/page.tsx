import { getTranslations, setRequestLocale } from "next-intl/server";
import { UnsubscribeForm } from "@/components/forms";
import { one, type SearchParams } from "@/lib/me";
import { alternates } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "unsubscribe" });
  return { title: t("title"), alternates: alternates(locale, "/unsubscribe"), robots: { index: false } };
}

/** The unsubscribe link in every email, WhatsApp and SMS lands here (?channel=EMAIL&address=…). */
export default async function Unsubscribe({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("unsubscribe");
  const channel = one(sp.channel)?.toUpperCase();
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
      <h1 className="font-heading text-4xl font-semibold">{t("title")}</h1>
      <p className="mt-2 text-sm text-muted">{t("text")}</p>
      <div className="mt-8 rounded-sm border border-line bg-paper p-6">
        <UnsubscribeForm initial={{ channel: ["EMAIL", "WHATSAPP", "SMS"].includes(channel ?? "") ? channel : undefined, address: one(sp.address)?.slice(0, 200) }} />
      </div>
    </div>
  );
}
