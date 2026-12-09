"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

/** Switches between English and Arabic on the same page. */
export function LocaleSwitch() {
  const t = useTranslations("common");
  const locale = useLocale();
  const path = usePathname();
  const other = locale === "ar" ? "en" : "ar";
  return (
    <Link href={path} locale={other} hrefLang={other} className="rounded-md border border-line px-3 py-2 text-sm font-medium hover:bg-ivory">
      {t("language")}
    </Link>
  );
}
