import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { publicApi } from "@/lib/api";
import { alternates, nameIn } from "@/lib/seo";
import type { Brand } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo" });
  return { title: t("brandsTitle"), alternates: alternates(locale, "/brands") };
}

export default async function Brands({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("brands");
  const brands = await publicApi<Brand[]>("/store/brands");
  return (
    <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 sm:pt-14">
      <h1 className="font-heading text-4xl font-semibold sm:text-5xl">{t("title")}</h1>
      <p className="mt-2 max-w-xl text-sm text-muted">{t("text")}</p>
      <ul className="mt-10 grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
        {brands.map((b) => (
          <li key={b.slug} className="bg-paper">
            <Link href={`/brands/${b.slug}`} className="block h-full px-6 py-8 transition hover:bg-ivory">
              <p className="text-[0.7rem] uppercase tracking-[0.22em] text-gold-ink">{t(b.category)}</p>
              <p className="mt-1 font-heading text-2xl">{b.name}</p>
              {nameIn(locale, b.descriptionEn ?? "", b.descriptionAr) && <p className="mt-2 line-clamp-2 text-sm text-muted">{nameIn(locale, b.descriptionEn ?? "", b.descriptionAr)}</p>}
              <p className="mt-3 text-xs text-muted">{t("count", { count: b.productCount ?? 0 })}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
