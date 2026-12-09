import type { Metadata } from "next";

/** The public address of the site (canonical links, sitemap, hreflang). */
export const SITE_URL = (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const ADMIN_URL = (process.env.ADMIN_URL ?? "http://localhost:3001").replace(/\/$/, "");

/**
 * Canonical and language links for a page that exists in both languages:
 * /en/… and /ar/…, with English as the default for search engines.
 */
export function alternates(locale: string, path: string): Metadata["alternates"] {
  const p = path === "/" ? "" : path;
  return {
    canonical: `${SITE_URL}/${locale}${p}`,
    languages: { en: `${SITE_URL}/en${p}`, ar: `${SITE_URL}/ar${p}`, "x-default": `${SITE_URL}/en${p}` },
  };
}

/** Product or brand name in the page's language (Arabic when there is one). */
export const nameIn = (locale: string, en: string, ar: string | null | undefined) => (locale === "ar" && ar ? ar : en);

/** JSON for a <script type="application/ld+json">, safe to put inside HTML. */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
