import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ProductImage } from "@/components/BottleArt";
import { HeartIcon } from "@/components/icons";
import { AddToBag } from "@/components/store/AddToBag";
import { ProductCard, ProductGrid } from "@/components/store/ProductCard";
import { Link } from "@/i18n/navigation";
import { ApiError, publicApi } from "@/lib/api";
import { toggleWish } from "@/lib/actions/shop";
import { aed } from "@/lib/format";
import { getMe, one, type SearchParams } from "@/lib/me";
import { alternates, jsonLd, nameIn, SITE_URL } from "@/lib/seo";
import type { Named, ProductDetail } from "@/lib/types";

const getProduct = cache(async (slug: string) => {
  try {
    return await publicApi<ProductDetail>(`/store/products/${encodeURIComponent(slug)}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const p = await getProduct(slug);
  const t = await getTranslations({ locale, namespace: "seo" });
  const name = nameIn(locale, p.nameEn, p.nameAr);
  const title = (locale === "ar" ? p.seoTitleAr : p.seoTitleEn) ?? `${p.brand.name} ${name}`;
  const description = (locale === "ar" ? p.seoDescriptionAr : p.seoDescriptionEn) ?? t("productDescription", { name, brand: p.brand.name });
  return {
    title,
    description,
    alternates: alternates(locale, `/product/${slug}`),
    openGraph: { title, description, images: p.images.slice(0, 1).map((i) => i.url) },
  };
}

export default async function ProductPage({ params, searchParams }: { params: Promise<{ locale: string; slug: string }>; searchParams: SearchParams }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("product");
  const te = await getTranslations("e");
  const tn = await getTranslations("nav");
  const [p, me] = await Promise.all([getProduct(slug), getMe()]);
  const name = nameIn(locale, p.nameEn, p.nameAr);
  const description = nameIn(locale, p.descriptionEn ?? "", p.descriptionAr);
  const enumText = (v: string | null) => (v ? (te.has(v) ? te(v) : v) : null);
  const sizes = p.variants.map((v) => ({
    id: v.id,
    label: [v.sizeMl ? t("sizeMl", { size: v.sizeMl }) : null, v.packType !== "RETAIL_BOX" ? enumText(v.packType) : null].filter(Boolean).join(" · ") || v.sku,
    price: aed(v.retailPriceAed, locale, { decimals: Number(v.retailPriceAed) % 1 ? 2 : 0 }),
    was: v.compareAtPriceAed ? aed(v.compareAtPriceAed, locale, { decimals: 0 }) : null,
    inStock: v.inStock,
    lowStock: v.lowStock,
  }));
  const layers: [string, Named[]][] = [
    [t("top"), p.notes.top],
    [t("heart"), p.notes.heart],
    [t("base"), p.notes.base],
  ];
  const hasNotes = layers.some(([, n]) => n.length);
  const images = p.images.length ? p.images : [null];
  const url = `${SITE_URL}/${locale}/product/${p.slug}`;

  // Structured data for search engines (schema.org Product with one offer per size)
  const ld = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: `${p.brand.name} ${p.nameEn}`,
    ...(p.nameAr ? { alternateName: p.nameAr } : {}),
    brand: { "@type": "Brand", name: p.brand.name },
    ...(p.descriptionEn ? { description: p.descriptionEn } : {}),
    image: p.images.map((i) => i.url),
    sku: p.variants[0]?.sku,
    url,
    offers: p.variants.map((v) => ({
      "@type": "Offer",
      sku: v.sku,
      ...(v.barcode ? { gtin: v.barcode } : {}),
      price: Number(v.retailPriceAed).toFixed(2),
      priceCurrency: "AED",
      availability: v.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      url,
    })),
    ...(p.reviews.count ? { aggregateRating: { "@type": "AggregateRating", ratingValue: p.reviews.average, reviewCount: p.reviews.count } } : {}),
  };
  const wishVariant = p.variants.find((v) => v.inStock) ?? p.variants[0];

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <nav aria-label={tn("shop")} className="mx-auto max-w-7xl px-4 pt-5 text-xs text-muted sm:px-6">
        <ol className="flex flex-wrap gap-1">
          <li><Link href="/shop" className="hover:underline">{tn("shop")}</Link> /</li>
          <li><Link href={`/brands/${p.brand.slug}`} className="hover:underline">{p.brand.name}</Link> /</li>
          <li aria-current="page" className="text-ink">{name}</li>
        </ol>
      </nav>
      <div className="mx-auto grid max-w-7xl gap-8 px-4 pt-5 sm:px-6 md:grid-cols-2 md:gap-14">
        {/* Images: swipe sideways on phones, stacked on larger screens */}
        <div className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0 md:flex-col md:overflow-visible">
          {images.map((img, i) => (
            <div key={img?.url ?? i} className="aspect-[4/5] w-full shrink-0 snap-center overflow-hidden bg-sand">
              <ProductImage url={img?.url} alt={(locale === "ar" ? img?.altAr : img?.altEn) ?? `${p.brand.name} ${name}`} seed={p.slug} />
            </div>
          ))}
        </div>

        <div className="min-w-0 md:sticky md:top-24 md:self-start">
          <Link href={`/brands/${p.brand.slug}`} className="text-xs uppercase tracking-[0.25em] text-gold-ink hover:underline">
            {p.brand.name}
          </Link>
          <h1 className="mt-2 font-heading text-4xl font-medium leading-tight sm:text-5xl">{name}</h1>
          <p className="mt-1 text-sm text-muted">{[enumText(p.concentration), p.gender ? te(p.gender) : null].filter(Boolean).join(" · ")}</p>
          {p.reviews.count > 0 && <p className="mt-2 text-sm" aria-label={t("rating", { rating: p.reviews.average ?? 0 })}>{"★".repeat(Math.round(p.reviews.average ?? 0))}<span className="text-muted"> · {t("reviewCount", { count: p.reviews.count })}</span></p>}

          <div className="mt-6">
            <AddToBag sizes={sizes} />
          </div>

          {wishVariant && (
            <div className="mt-4">
              {me?.type === "RETAIL_CUSTOMER" ? (
                one(sp.wish) ? (
                  <p role="status" className="text-sm text-good">{t("wishSaved")}</p>
                ) : (
                  <form action={toggleWish}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="variantId" value={wishVariant.id} />
                    <input type="hidden" name="back" value={`/${locale}/product/${p.slug}`} />
                    <button type="submit" className="inline-flex items-center gap-2 text-sm underline-offset-4 hover:underline">
                      <HeartIcon /> {t("wishAdd")}
                    </button>
                  </form>
                )
              ) : (
                <Link href={`/login?next=${encodeURIComponent(`/${locale}/product/${p.slug}`)}`} className="inline-flex items-center gap-2 text-sm text-muted underline-offset-4 hover:underline">
                  <HeartIcon /> {t("wishSignIn")}
                </Link>
              )}
            </div>
          )}

          <ul className="mt-6 space-y-1 border-t border-line pt-4 text-sm text-muted">
            <li>{t("delivery")}</li>
            <li>{t("vat")}</li>
          </ul>

          {description && <p className="mt-6 whitespace-pre-line leading-relaxed">{description}</p>}

          {hasNotes && (
            <section className="mt-8" aria-labelledby="notes">
              <h2 id="notes" className="font-heading text-2xl font-semibold">{t("notesTitle")}</h2>
              <ol className="mt-4 space-y-3">
                {layers.map(([label, notes]) =>
                  notes.length ? (
                    <li key={label} className="grid grid-cols-[5.5rem_1fr] items-baseline gap-3 border-b border-line pb-3">
                      <span className="text-xs uppercase tracking-[0.18em] text-gold-ink">{label}</span>
                      <span>{notes.map((n) => nameIn(locale, n.nameEn, n.nameAr)).join(" · ")}</span>
                    </li>
                  ) : null,
                )}
              </ol>
            </section>
          )}

          <section className="mt-8" aria-labelledby="details">
            <h2 id="details" className="font-heading text-2xl font-semibold">{t("details")}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              {(
                [
                  [t("family"), p.fragranceFamily ? nameIn(locale, p.fragranceFamily.nameEn, p.fragranceFamily.nameAr) : null],
                  [t("concentration"), enumText(p.concentration)],
                  [t("for"), p.gender ? te(p.gender) : null],
                  [t("perfumer"), p.perfumer],
                  [t("year"), p.launchYear],
                ] as [string, string | number | null][]
              )
                .filter(([, v]) => v != null && v !== "")
                .map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs uppercase tracking-wide text-muted">{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
            </dl>
          </section>
        </div>
      </div>

      {p.reviews.count > 0 && (
        <section className="mx-auto mt-14 max-w-3xl px-4 sm:px-6" aria-labelledby="reviews">
          <h2 id="reviews" className="font-heading text-3xl font-semibold">{t("reviews")}</h2>
          <ul className="mt-4 divide-y divide-line">
            {p.reviews.items.map((r, i) => (
              <li key={i} className="py-4">
                <p className="text-sm" aria-label={t("rating", { rating: r.rating })}>{"★".repeat(r.rating)}</p>
                {r.title && <p className="font-medium">{r.title}</p>}
                {r.body && <p className="text-sm text-muted">{r.body}</p>}
                <p className="mt-1 text-xs text-muted">{r.name}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.related.length > 0 && (
        <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <h2 className="mb-8 font-heading text-3xl font-semibold">{t("related", { brand: p.brand.name })}</h2>
          <ProductGrid>
            {p.related.map((r) => (
              <ProductCard key={r.slug} p={r} />
            ))}
          </ProductGrid>
        </section>
      )}
    </article>
  );
}
