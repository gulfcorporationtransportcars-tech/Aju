import type { Metadata, Viewport } from "next";
import { Amiri, Cormorant_Garamond, IBM_Plex_Sans_Arabic, Inter } from "next/font/google";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { dirOf, isLocale, LOCALES } from "@/i18n/routing";
import { alternates, SITE_URL } from "@/lib/seo";
import "../globals.css";

const CLIENT_NAMESPACES = ["common", "product", "checkout", "emirate", "auth", "order", "unsubscribe", "lp", "b2b", "client"] as const;

const heading = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--lx-heading-latin", display: "swap" });
const body = Inter({ subsets: ["latin"], variable: "--lx-body-latin", display: "swap" });
const headingAr = Amiri({ subsets: ["arabic"], weight: ["400", "700"], variable: "--lx-heading-ar", display: "swap" });
const bodyAr = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600"], variable: "--lx-body-ar", display: "swap" });

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo" });
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: t("homeTitle"), template: "%s · LUXORA" },
    description: t("homeDescription"),
    alternates: alternates(locale, "/"),
    openGraph: { siteName: "LUXORA", locale: locale === "ar" ? "ar_AE" : "en_AE", type: "website" },
  };
}

export const viewport: Viewport = { themeColor: "#0b0b0b", width: "device-width", initialScale: 1 };

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  // Only the text the browser-side forms use; pages render the rest on the server
  const all = await getMessages();
  const messages = Object.fromEntries(CLIENT_NAMESPACES.map((ns) => [ns, all[ns]]));
  const fonts = [heading.variable, body.variable, headingAr.variable, bodyAr.variable].join(" ");
  // Arabic pages use the Arabic faces first, falling back to the Latin ones for names and numbers
  const stacks =
    locale === "ar"
      ? { "--lx-heading": "var(--lx-heading-ar), var(--lx-heading-latin)", "--lx-body": "var(--lx-body-ar), var(--lx-body-latin)" }
      : { "--lx-heading": "var(--lx-heading-latin)", "--lx-body": "var(--lx-body-latin)" };
  return (
    <html lang={locale} dir={dirOf(locale)} className={fonts} style={stacks as React.CSSProperties}>
      <body className="min-h-dvh font-sans antialiased">
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Dubai">
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
