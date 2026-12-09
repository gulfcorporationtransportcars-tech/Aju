import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { aed } from "@/lib/format";
import { nameIn } from "@/lib/seo";
import type { ProductCard as Card } from "@/lib/types";
import { ProductImage } from "../BottleArt";

/** One perfume in a grid: image first, then house, name and price. */
export async function ProductCard({ p, priority = false }: { p: Card; priority?: boolean }) {
  const locale = await getLocale();
  const t = await getTranslations("shop");
  const te = await getTranslations("e");
  const name = nameIn(locale, p.nameEn, p.nameAr);
  const alt = (locale === "ar" ? p.image?.altAr : p.image?.altEn) ?? `${p.brand.name} ${name}`;
  return (
    <article className="group relative min-w-0">
      <Link href={`/product/${p.slug}`} className="block" data-priority={priority || undefined}>
        <div className="relative aspect-[4/5] overflow-hidden bg-sand">
          <ProductImage url={p.image?.url} alt={alt} seed={p.slug} className="transition duration-700 group-hover:scale-[1.03]" />
          {!p.inStock && <span className="absolute start-3 top-3 bg-paper/90 px-2 py-1 text-[0.7rem] uppercase tracking-widest text-ink">{t("soldOut")}</span>}
          {p.inStock && p.compareAtPriceAed && <span className="absolute start-3 top-3 bg-noir px-2 py-1 text-[0.7rem] uppercase tracking-widest text-gold">{t("sale")}</span>}
        </div>
        <div className="pt-3 text-center">
          <p className="text-[0.7rem] uppercase tracking-[0.22em] text-muted">{p.brand.name}</p>
          <h3 className="mt-1 font-heading text-lg leading-snug sm:text-xl">{name}</h3>
          {p.concentration && <p className="text-xs text-muted">{te.has(p.concentration) ? te(p.concentration) : p.concentration}</p>}
          {p.fromPriceAed && (
            <p className="mt-1 text-sm tabular-nums">
              {p.sizes.length > 1 ? t("from", { price: aed(p.fromPriceAed, locale, { decimals: 0 }) }) : aed(p.fromPriceAed, locale, { decimals: 0 })}
              {p.compareAtPriceAed && <s className="ms-2 text-muted">{aed(p.compareAtPriceAed, locale, { decimals: 0 })}</s>}
            </p>
          )}
        </div>
      </Link>
    </article>
  );
}

export function ProductGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 md:grid-cols-3 lg:grid-cols-4">{children}</div>;
}
