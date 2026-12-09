import { getTranslations } from "next-intl/server";
import { ProductImage } from "@/components/BottleArt";
import { Tabs } from "@/components/Tabs";
import { btn, Empty, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { toggleWish } from "@/lib/actions/shop";
import { aed } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import { nameIn } from "@/lib/seo";
import type { WishItem } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "account" });
  return { title: t("wishlist"), robots: { index: false } };
}

export default async function Wishlist({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "RETAIL_CUSTOMER", "/account/wishlist");
  const t = await getTranslations("account");
  const tp = await getTranslations("product");
  const items = await load(locale, () => api<WishItem[]>("/store/account/wishlist"));
  return (
    <div className="mx-auto max-w-4xl px-4 pt-10 sm:px-6">
      <PageTitle title={t("title")} />
      <Tabs label={t("title")} active="wishlist" items={[{ key: "orders", href: "/account", label: t("orders") }, { key: "wishlist", href: "/account/wishlist", label: t("wishlist") }]} />
      {items.length === 0 ? (
        <Empty>{t("noWishlist")}</Empty>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {items.map((w) => {
            const name = nameIn(locale, w.product.nameEn, w.product.nameAr);
            return (
              <li key={w.id} className="grid grid-cols-[4.5rem_1fr] gap-4 py-4">
                <Link href={`/product/${w.product.slug}`} className="block aspect-[4/5] overflow-hidden bg-sand">
                  <ProductImage url={w.product.images[0]?.url} alt={name} seed={w.product.slug} />
                </Link>
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[0.7rem] uppercase tracking-[0.2em] text-muted">{w.product.brand.name}</p>
                    <Link href={`/product/${w.product.slug}`} className="font-heading text-xl hover:underline">
                      {name}
                    </Link>
                    <p className="text-sm text-muted">
                      {w.sizeMl ? tp("sizeMl", { size: w.sizeMl }) : null} · {aed(w.retailPriceAed, locale)} · {!w.onSale ? t("notOnSale") : w.inStock ? tp("inStock") : tp("soldOut")}
                    </p>
                  </div>
                  <form action={toggleWish}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="variantId" value={w.id} />
                    <input type="hidden" name="remove" value="1" />
                    <input type="hidden" name="back" value={`/${locale}/account/wishlist`} />
                    <button type="submit" className={btn.quiet}>
                      {t("remove")}
                    </button>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
