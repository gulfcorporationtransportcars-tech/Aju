import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProductCard, ProductGrid } from "@/components/store/ProductCard";
import { Pager } from "@/components/store/Pager";
import { FILTER_KEYS, ShopFilters } from "@/components/store/ShopFilters";
import { publicApi } from "@/lib/api";
import { one, type SearchParams } from "@/lib/me";
import { alternates } from "@/lib/seo";
import type { Filters, Page, ProductCard as Card } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo" });
  return { title: t("shopTitle"), description: t("shopDescription"), alternates: alternates(locale, "/shop") };
}

export default async function Shop({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("shop");
  const query = Object.fromEntries(FILTER_KEYS.map((k) => [k, one(sp[k])?.slice(0, 100)]).filter(([, v]) => v)) as Record<string, string>;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [list, filters] = await Promise.all([
    publicApi<Page<Card>>("/store/products", { ...query, page, pageSize: 24 }).catch(() => ({ items: [], total: 0, page: 1, pageSize: 24 })),
    publicApi<Filters>("/store/filters"),
  ]);
  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 sm:pt-12">
      <div className="mb-6 sm:mb-8">
        <h1 className="font-heading text-4xl font-semibold sm:text-5xl">{query.q ? t("searchFor", { q: query.q }) : t("title")}</h1>
        <p className="mt-2 text-sm text-muted" aria-live="polite">
          {t("results", { count: list.total })}
        </p>
      </div>
      <div className="grid gap-8 lg:grid-cols-[15rem_1fr]">
        <ShopFilters base="/shop" filters={filters} query={query} />
        <div className="min-w-0">
          {list.items.length ? (
            <ProductGrid>
              {list.items.map((p) => (
                <ProductCard key={p.slug} p={p} />
              ))}
            </ProductGrid>
          ) : (
            <p className="py-16 text-center text-muted">{t("empty")}</p>
          )}
          <Pager base="/shop" query={query} page={list.page} pageSize={list.pageSize} total={list.total} />
        </div>
      </div>
    </div>
  );
}
