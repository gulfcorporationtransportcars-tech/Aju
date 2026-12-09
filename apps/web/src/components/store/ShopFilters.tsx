import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { nameIn } from "@/lib/seo";
import type { Filters } from "@/lib/types";
import { btn } from "../ui";

export const FILTER_KEYS = ["q", "brand", "gender", "concentration", "family", "minPrice", "maxPrice", "sort"] as const;

/**
 * Filters as a normal GET form, so they work without JavaScript and every filtered list has
 * its own address (shareable, indexable). On phones they fold away under "Filters".
 */
export async function ShopFilters({ base, filters, query, hideBrand = false }: { base: string; filters: Filters; query: Record<string, string>; hideBrand?: boolean }) {
  const t = await getTranslations("shop");
  const te = await getTranslations("e");
  const locale = await getLocale();
  const field = "w-full min-w-0 rounded-sm border border-line bg-paper px-3 py-2 text-sm";
  const lbl = "mb-1 block text-xs font-medium uppercase tracking-[0.15em] text-muted";
  const active = FILTER_KEYS.some((k) => k !== "sort" && k !== "q" && query[k]);
  const sorts: [string, string][] = [
    ["featured", t("sortFeatured")],
    ["newest", t("sortNewest")],
    ["price_asc", t("sortPriceAsc")],
    ["price_desc", t("sortPriceDesc")],
    ["name", t("sortName")],
  ];
  const form = (
    <form action={`/${locale}${base}`} className="space-y-4">
      {query.q && <input type="hidden" name="q" value={query.q} />}
      <label className="block">
        <span className={lbl}>{t("sort")}</span>
        <select name="sort" defaultValue={query.sort ?? "featured"} className={field}>
          {sorts.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {!hideBrand && filters.brands.length > 0 && (
        <label className="block">
          <span className={lbl}>{t("brand")}</span>
          <select name="brand" defaultValue={query.brand ?? ""} className={field}>
            <option value="">{t("any")}</option>
            {filters.brands.map((b) => (
              <option key={b.slug} value={b.slug}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {filters.genders.length > 0 && (
        <fieldset>
          <legend className={lbl}>{t("gender")}</legend>
          <div className="flex flex-wrap gap-2">
            {["", ...filters.genders].map((g) => (
              <label key={g || "any"} className="cursor-pointer">
                <input type="radio" name="gender" value={g} defaultChecked={(query.gender ?? "") === g} className="peer sr-only" />
                <span className="inline-block rounded-full border border-line bg-paper px-3 py-1.5 text-sm peer-checked:border-noir peer-checked:bg-noir peer-checked:text-gold peer-focus-visible:outline-2 peer-focus-visible:outline-gold-deep">
                  {g ? te(g) : t("any")}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {filters.concentrations.length > 0 && (
        <label className="block">
          <span className={lbl}>{t("concentration")}</span>
          <select name="concentration" defaultValue={query.concentration ?? ""} className={field}>
            <option value="">{t("any")}</option>
            {filters.concentrations.map((c) => (
              <option key={c} value={c}>
                {te.has(c) ? te(c) : c}
              </option>
            ))}
          </select>
        </label>
      )}
      {filters.families.length > 0 && (
        <label className="block">
          <span className={lbl}>{t("family")}</span>
          <select name="family" defaultValue={query.family ?? ""} className={field}>
            <option value="">{t("any")}</option>
            {filters.families.map((f) => (
              <option key={f.id} value={f.id}>
                {nameIn(locale, f.nameEn, f.nameAr)}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset>
        <legend className={lbl}>{t("price")}</legend>
        <div className="flex items-center gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">{t("min")}</span>
            <input type="number" inputMode="numeric" min={0} name="minPrice" defaultValue={query.minPrice} placeholder={`${t("min")} ${filters.price.min}`} className={field} dir="ltr" />
          </label>
          <span aria-hidden>–</span>
          <label className="min-w-0 flex-1">
            <span className="sr-only">{t("max")}</span>
            <input type="number" inputMode="numeric" min={0} name="maxPrice" defaultValue={query.maxPrice} placeholder={`${t("max")} ${filters.price.max}`} className={field} dir="ltr" />
          </label>
        </div>
      </fieldset>
      <button type="submit" className={`${btn.primary} w-full`}>
        {t("apply")}
      </button>
      {active && (
        <Link href={query.q ? `${base}?q=${encodeURIComponent(query.q)}` : base} className="block text-center text-sm text-muted underline-offset-4 hover:underline">
          {t("clear")}
        </Link>
      )}
    </form>
  );
  return (
    <aside className="min-w-0">
      <details className="group border-y border-line lg:hidden" open={active}>
        <summary className="flex cursor-pointer items-center justify-between py-3 text-sm font-medium uppercase tracking-[0.18em]">
          {t("filters")}
          <span aria-hidden className="text-lg transition group-open:rotate-45">+</span>
        </summary>
        <div className="pb-5">{form}</div>
      </details>
      <div className="hidden lg:block">{form}</div>
    </aside>
  );
}
