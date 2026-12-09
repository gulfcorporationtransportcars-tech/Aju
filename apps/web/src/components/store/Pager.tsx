import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

/** Previous / next links that keep the filters in the address. */
export async function Pager({ base, query, page, pageSize, total }: { base: string; query: Record<string, string>; page: number; pageSize: number; total: number }) {
  const t = await getTranslations("common");
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (p: number) => `${base}?${new URLSearchParams({ ...query, page: String(p) })}`;
  const cls = "rounded-sm border border-line bg-paper px-4 py-2 text-sm hover:border-gold-deep";
  return (
    <nav aria-label={t("pageOf", { page, pages })} className="mt-12 flex items-center justify-center gap-3">
      {page > 1 && (
        <Link href={href(page - 1)} rel="prev" className={cls}>
          {t("prev")}
        </Link>
      )}
      <span className="text-sm text-muted">{t("pageOf", { page, pages })}</span>
      {page < pages && (
        <Link href={href(page + 1)} rel="next" className={cls}>
          {t("next")}
        </Link>
      )}
    </nav>
  );
}
