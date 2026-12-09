import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Pager } from "@/components/store/Pager";
import { ProductCard, ProductGrid } from "@/components/store/ProductCard";
import { FILTER_KEYS, ShopFilters } from "@/components/store/ShopFilters";
import { ApiError, publicApi } from "@/lib/api";
import { one, type SearchParams } from "@/lib/me";
import { alternates, nameIn } from "@/lib/seo";
import type { Brand, Filters, Page, ProductCard as Card } from "@/lib/types";

const getBrand = async (slug: string) => {
  try {
    return await publicApi<Brand>(`/store/brands/${encodeURIComponent(slug)}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const t = await getTranslations({ locale, namespace: "seo" });
  const b = await getBrand(slug);
  return { title: t("brandTitle", { brand: b.name }), description: t("brandDescription", { brand: b.name }), alternates: alternates(locale, `/brands/${slug}`) };
}

export default async function BrandPage({ params, searchParams }: { params: Promise<{ locale: string; slug: string }>; searchParams: SearchParams }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("brands");
  const ts = await getTranslations("shop");
  const brand = await getBrand(slug);
  const query = Object.fromEntries(FILTER_KEYS.map((k) => [k, one(sp[k])?.slice(0, 100)]).filter(([, v]) => v)) as Record<string, string>;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [list, filters] = await Promise.all([publicApi<Page<Card>>("/store/products", { ...query, brand: slug, page, pageSize: 24 }), publicApi<Filters>("/store/filters")]);
  const description = nameIn(locale, brand.descriptionEn ?? "", brand.descriptionAr);
  return (
    <>
      <section className="bg-noir text-ivory">
        <div className="mx-auto max-w-7xl px-4 py-12 text-center sm:px-6 sm:py-16">
          <p className="text-xs uppercase tracking-[0.3em] text-gold">{t(brand.category)}</p>
          <h1 className="mt-3 font-heading text-4xl font-medium sm:text-6xl">{brand.name}</h1>
          {description && <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-mist">{description}</p>}
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6">
        <p className="mb-6 text-sm text-muted">{ts("results", { count: list.total })}</p>
        <div className="grid gap-8 lg:grid-cols-[15rem_1fr]">
          <ShopFilters base={`/brands/${slug}`} filters={filters} query={query} hideBrand />
          <div className="min-w-0">
            {list.items.length ? (
              <ProductGrid>
                {list.items.map((p) => (
                  <ProductCard key={p.slug} p={p} />
                ))}
              </ProductGrid>
            ) : (
              <p className="py-16 text-center text-muted">{ts("empty")}</p>
            )}
            <Pager base={`/brands/${slug}`} query={query} page={list.page} pageSize={list.pageSize} total={list.total} />
          </div>
        </div>
      </div>
    </>
  );
}
