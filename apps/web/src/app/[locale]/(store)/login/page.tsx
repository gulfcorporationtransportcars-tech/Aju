import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms";
import { Alert } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getMe, one, type SearchParams } from "@/lib/me";
import { ADMIN_URL, alternates } from "@/lib/seo";
import { nextFor } from "@/lib/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  return { title: t("title"), alternates: alternates(locale, "/login"), robots: { index: false } };
}

export default async function Login({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("auth");
  const next = one(sp.next);
  const me = await getMe();
  // Already signed in: straight on to their area
  if (me) redirect(nextFor(me.type, locale, next));
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
      <h1 className="text-center font-heading text-4xl font-semibold">{t("title")}</h1>
      <p className="mt-2 text-center text-sm text-muted">{t("subtitle")}</p>
      <div className="mt-8 rounded-sm border border-line bg-paper p-6 sm:p-8">
        {one(sp.expired) && (
          <div className="mb-4">
            <Alert tone="warning">{t("expired")}</Alert>
          </div>
        )}
        <LoginForm next={next} staffUrl={`${ADMIN_URL}/${locale}/login`} />
      </div>
      <div className="mt-6 space-y-3 text-center text-sm">
        <p>
          {t("noAccount")}{" "}
          <Link href={next ? `/account/signup?next=${encodeURIComponent(next)}` : "/account/signup"} className="font-medium underline underline-offset-4">
            {t("create")}
          </Link>
        </p>
        <p className="text-muted">{t("portalNote")}</p>
      </div>
    </div>
  );
}
