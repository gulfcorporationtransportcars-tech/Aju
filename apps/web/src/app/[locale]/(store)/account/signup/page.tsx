import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { SignupForm } from "@/components/forms";
import { Link } from "@/i18n/navigation";
import { getMe, one, type SearchParams } from "@/lib/me";
import { alternates } from "@/lib/seo";
import { homeFor } from "@/lib/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  return { title: t("signupTitle"), alternates: alternates(locale, "/account/signup") };
}

export default async function Signup({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const next = one((await searchParams).next);
  const t = await getTranslations("auth");
  const me = await getMe();
  if (me) redirect(homeFor(me.type, locale));
  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:py-16">
      <h1 className="text-center font-heading text-4xl font-semibold">{t("signupTitle")}</h1>
      <p className="mt-2 text-center text-sm text-muted">{t("signupText")}</p>
      <div className="mt-8 rounded-sm border border-line bg-paper p-6 sm:p-8">
        <SignupForm next={next} />
      </div>
      <p className="mt-6 text-center text-sm">
        <Link href="/login" className="underline underline-offset-4">
          {t("haveAccount")}
        </Link>
      </p>
    </div>
  );
}
