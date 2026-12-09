"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link, usePathname } from "@/i18n/navigation";

/** Switches between English and Arabic on the same page (keeping filters in the address). */
export function LocaleSwitch({ className = "" }: { className?: string }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const path = usePathname();
  const search = useSearchParams();
  const other = locale === "ar" ? "en" : "ar";
  const qs = search.toString();
  return (
    <Link href={qs ? `${path}?${qs}` : path} locale={other} hrefLang={other} lang={other} className={className}>
      {t("language")}
    </Link>
  );
}
