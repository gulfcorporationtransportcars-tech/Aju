import { getTranslations, setRequestLocale } from "next-intl/server";
import { Wordmark } from "@/components/Wordmark";
import { Link } from "@/i18n/navigation";
import { LoginForm } from "./LoginForm";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth" });
  return { title: t("title") };
}

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ expired?: string; outside?: string; next?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("auth");
  const tc = await getTranslations("common");
  return (
    <main className="grid min-h-dvh place-items-center bg-noir px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <Wordmark className="text-4xl" />
          <p className="mt-2 text-sm text-[#d9d2c3]">{tc("tagline")}</p>
        </div>
        <div className="rounded-lg bg-paper p-6 shadow-xl sm:p-8">
          <h1 className="font-heading text-3xl font-semibold">{t("title")}</h1>
          <p className="mb-6 text-sm text-muted">{t("subtitle")}</p>
          {sp.expired && <p role="status" className="mb-4 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{tc("sessionExpired")}</p>}
          {sp.outside && <p role="status" className="mb-4 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{t("outsideUser")}</p>}
          <LoginForm locale={locale} next={sp.next} />
        </div>
        <p className="mt-6 text-center">
          <Link href="/login" locale={locale === "ar" ? "en" : "ar"} className="text-sm text-[#d9d2c3] underline-offset-4 hover:underline">
            {tc("language")}
          </Link>
        </p>
      </div>
    </main>
  );
}
