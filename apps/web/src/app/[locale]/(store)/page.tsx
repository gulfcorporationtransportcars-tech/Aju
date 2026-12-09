import { getTranslations, setRequestLocale } from "next-intl/server";
import { BottleArt } from "@/components/BottleArt";
import { ProductCard, ProductGrid } from "@/components/store/ProductCard";
import { btn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { publicApi } from "@/lib/api";
import { alternates, jsonLd, SITE_URL } from "@/lib/seo";
import type { Brand, Page, ProductCard as Card } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo" });
  return { title: { absolute: t("homeTitle") }, description: t("homeDescription"), alternates: alternates(locale, "/") };
}

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
  const tb = await getTranslations("brands");
  const [latest, brands] = await Promise.all([publicApi<Page<Card>>("/store/products", { sort: "newest", pageSize: 8 }), publicApi<Brand[]>("/store/brands")]);
  const heroSeed = latest.items[0]?.slug ?? "luxora";
  const promises = [
    [t("promiseDelivery"), t("promiseDeliveryText")],
    [t("promiseCod"), t("promiseCodText")],
    [t("promiseGift"), t("promiseGiftText")],
  ];
  const org = { "@context": "https://schema.org", "@type": "Organization", name: "LUXORA", url: `${SITE_URL}/${locale}`, legalName: "LUXORA Perfume & Cosmetics Trading LLC", address: { "@type": "PostalAddress", addressLocality: "Dubai", addressCountry: "AE" } };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(org) }} />
      {/* Hero: black and gold, with the house's bottle art */}
      <section className="relative overflow-hidden bg-noir text-ivory">
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 pb-14 pt-10 sm:px-6 md:grid-cols-2 md:pb-20 md:pt-16">
          <div className="order-2 text-center md:order-1 md:text-start">
            <p className="text-xs uppercase tracking-[0.3em] text-gold">{t("eyebrow")}</p>
            <h1 className="mt-4 font-heading text-[2.6rem] font-medium leading-[1.05] sm:text-6xl">{t("heroTitle")}</h1>
            <p className="mx-auto mt-5 max-w-md text-base leading-relaxed text-mist md:mx-0">{t("heroText")}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3 md:justify-start">
              <Link href="/shop" className="inline-flex items-center rounded-sm bg-gold px-6 py-3 text-sm font-medium tracking-wide text-noir transition hover:bg-[#d8b95e]">
                {t("heroCta")}
              </Link>
              <Link href="/brands" className="inline-flex items-center rounded-sm border border-gold/60 px-6 py-3 text-sm tracking-wide text-gold transition hover:bg-gold hover:text-noir">
                {t("heroSecondary")}
              </Link>
            </div>
          </div>
          <div className="order-1 mx-auto w-56 sm:w-72 md:order-2 md:w-full md:max-w-sm">
            <div className="aspect-[4/5] overflow-hidden rounded-t-full border border-gold/30">
              <BottleArt seed={heroSeed} />
            </div>
          </div>
        </div>
      </section>

      {/* Three promises */}
      <section className="border-b border-line bg-paper">
        <ul className="mx-auto grid max-w-7xl gap-6 px-4 py-6 text-center sm:grid-cols-3 sm:px-6">
          {promises.map(([title, text]) => (
            <li key={title}>
              <p className="font-heading text-lg font-semibold">{title}</p>
              <p className="text-sm text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* New arrivals */}
      <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h2 className="font-heading text-3xl font-semibold sm:text-4xl">{t("newTitle")}</h2>
            <span className="lx-rule mt-3" />
          </div>
          <Link href="/shop?sort=newest" className="text-sm underline-offset-4 hover:underline">
            {t("viewAll")}
          </Link>
        </div>
        {latest.items.length ? (
          <ProductGrid>
            {latest.items.map((p, i) => (
              <ProductCard key={p.slug} p={p} priority={i < 2} />
            ))}
          </ProductGrid>
        ) : (
          <p className="py-10 text-center text-muted">{t("emptyShop")}</p>
        )}
      </section>

      {/* The houses */}
      {brands.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6">
          <h2 className="font-heading text-3xl font-semibold sm:text-4xl">{t("housesTitle")}</h2>
          <p className="mt-2 text-sm text-muted">{t("housesText")}</p>
          <ul className="mt-8 grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-3 lg:grid-cols-4">
            {brands.slice(0, 12).map((b) => (
              <li key={b.slug} className="bg-paper">
                <Link href={`/brands/${b.slug}`} className="flex h-full flex-col items-center justify-center gap-1 px-3 py-8 text-center transition hover:bg-ivory">
                  <span className="font-heading text-xl tracking-wide">{b.name}</span>
                  <span className="text-[0.7rem] uppercase tracking-[0.2em] text-muted">{tb(b.category)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Trade customers */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
        <div className="grid gap-6 border border-line bg-sand px-6 py-10 sm:grid-cols-[1fr_auto] sm:items-center sm:px-10">
          <div>
            <h2 className="font-heading text-2xl font-semibold sm:text-3xl">{t("tradeTitle")}</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{t("tradeText")}</p>
          </div>
          <Link href="/login?next=%2Fb2b" className={btn.secondary}>
            {t("tradeCta")}
          </Link>
        </div>
      </section>
    </>
  );
}
