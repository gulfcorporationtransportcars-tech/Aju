import type { MetadataRoute } from "next";
import { API_URL } from "@/lib/api";
import { SITE_URL } from "@/lib/seo";

// Read SITE_URL when the site runs; the API answer is cached for an hour
export const dynamic = "force-dynamic";

interface SitemapData {
  products: { slug: string; updatedAt: string }[];
  brands: { slug: string; updatedAt: string }[];
}

/** Every public shop page in English and Arabic, each pointing to its other-language twin. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let data: SitemapData = { products: [], brands: [] };
  try {
    const res = await fetch(`${API_URL}/api/v1/store/sitemap`, { next: { revalidate: 3600 } });
    if (res.ok) data = (await res.json()) as SitemapData;
  } catch {
    // the API is down: still list the fixed pages
  }
  const entry = (path: string, lastModified?: string, priority = 0.6): MetadataRoute.Sitemap[number] => ({
    url: `${SITE_URL}/en${path}`,
    lastModified: lastModified ? new Date(lastModified) : undefined,
    priority,
    alternates: { languages: { en: `${SITE_URL}/en${path}`, ar: `${SITE_URL}/ar${path}` } },
  });
  const both = (e: MetadataRoute.Sitemap[number]): MetadataRoute.Sitemap => [e, { ...e, url: e.url.replace(`${SITE_URL}/en`, `${SITE_URL}/ar`) }];
  return [
    ...both(entry("", undefined, 1)),
    ...both(entry("/shop", undefined, 0.9)),
    ...both(entry("/brands", undefined, 0.8)),
    ...data.brands.flatMap((b) => both(entry(`/brands/${b.slug}`, b.updatedAt, 0.7))),
    ...data.products.flatMap((p) => both(entry(`/product/${p.slug}`, p.updatedAt, 0.8))),
  ];
}
