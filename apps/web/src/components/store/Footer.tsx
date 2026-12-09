import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import { LocaleSwitch } from "../LocaleSwitch";
import { Wordmark } from "../Wordmark";

export interface CompanyProfile {
  legalName?: string;
  legalNameAr?: string;
  licenceNumber?: string;
  businessAddress?: string;
  phone?: string;
}

export async function Footer({ company }: { company: CompanyProfile | null }) {
  const t = await getTranslations("footer");
  const tn = await getTranslations("nav");
  const locale = await getLocale();
  const year = new Date().getFullYear();
  const col = "space-y-2 text-sm";
  const head = "mb-3 text-xs font-medium uppercase tracking-[0.2em] text-gold";
  const link = "text-mist transition hover:text-gold";
  return (
    <footer className="mt-20 bg-noir text-mist">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div className="space-y-3">
          <Wordmark className="text-2xl" />
          <p className="max-w-xs text-sm leading-relaxed">{t("about")}</p>
          <p className="text-xs">{t("delivery")}</p>
        </div>
        <nav aria-label={t("shop")}>
          <p className={head}>{t("shop")}</p>
          <ul className={col}>
            <li><Link className={link} href="/shop">{tn("shop")}</Link></li>
            <li><Link className={link} href="/brands">{tn("brands")}</Link></li>
            <li><Link className={link} href="/order">{tn("track")}</Link></li>
          </ul>
        </nav>
        <nav aria-label={t("business")}>
          <p className={head}>{t("business")}</p>
          <ul className={col}>
            <li><Link className={link} href="/b2b">{tn("trade")}</Link></li>
            <li><Link className={link} href="/client">{tn("clients")}</Link></li>
          </ul>
        </nav>
        <div>
          <p className={head}>{t("help")}</p>
          <ul className={col}>
            {company?.phone && (
              <li>
                {t("call")}:{" "}
                <a className={link} href={`tel:${company.phone.replace(/\s/g, "")}`} dir="ltr">
                  {company.phone}
                </a>
              </li>
            )}
            {company?.businessAddress && <li className="text-xs leading-relaxed">{company.businessAddress}</li>}
            <li><Link className={link} href="/unsubscribe">{t("unsubscribe")}</Link></li>
            <li>
              <Suspense>
                <LocaleSwitch className="text-gold underline-offset-4 hover:underline" />
              </Suspense>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-noir-soft">
        <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2 px-4 py-5 text-xs sm:px-6">
          <p>{locale === "ar" && company?.legalNameAr ? `© ${year} ${company.legalNameAr}` : t("rights", { year })}</p>
          {company?.licenceNumber && <p>{t("licence", { number: company.licenceNumber })}</p>}
        </div>
      </div>
    </footer>
  );
}
