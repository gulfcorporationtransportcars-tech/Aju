import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import type { Option } from "@/lib/forms/types";

export interface Column<T> {
  key: string;
  /** Message key under "f" (defaults to key). */
  label?: string;
  render?: (row: T) => ReactNode;
  align?: "end";
  /** Hide on phones (the first column always shows). */
  wideOnly?: boolean;
}

type Query = Record<string, string | undefined>;

export const hrefWith = (base: string, query: Query, change: Query) => {
  const p = new URLSearchParams(Object.entries({ ...query, ...change }).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);
  return `${base}${p.size ? `?${p}` : ""}`;
};

/** Sub-menu for a module's pages (e.g. Orders · Quotations · Invoices). */
export async function SubNav({ items, active }: { items: { key: string; href: string; label: string }[]; active: string }) {
  return (
    <nav aria-label="Section" className="relative mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${i.key === active ? "border-gold-deep font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

/** Search box and filters, sent as a normal GET form so the URL can be shared and bookmarked. */
export async function Toolbar({ base, query, search = true, filters = [], children }: { base: string; query: Query; search?: boolean; filters?: { name: string; label: string; options: Option[] }[]; children?: ReactNode }) {
  const t = await getTranslations("ui");
  const locale = await getLocale();
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <form action={`/${locale}${base}`} className="flex flex-wrap items-end gap-2">
        {search && (
          <label className="block">
            <span className="sr-only">{t("search")}</span>
            <input type="search" name="q" defaultValue={query.q} placeholder={t("search")} className="w-56 max-w-full rounded-md border border-line bg-paper px-3 py-2 text-sm" />
          </label>
        )}
        {filters.map((f) => (
          <label key={f.name} className="block">
            <span className="mb-1 block text-xs text-muted">{f.label}</span>
            <select name={f.name} defaultValue={query[f.name] ?? ""} className="rounded-md border border-line bg-paper px-3 py-2 text-sm">
              <option value="">{t("all")}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        {(search || filters.length > 0) && (
          <button type="submit" className="rounded-md border border-line bg-paper px-3 py-2 text-sm hover:border-gold-deep">
            {t("apply")}
          </button>
        )}
      </form>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

/** A table that turns into stacked cards on phones. Rows link to the record when `href` is given. */
export async function DataTable<T extends { id?: string }>({ columns, rows, href, empty }: { columns: Column<T>[]; rows: T[]; href?: (row: T) => string | null; empty?: string }) {
  const t = await getTranslations("f");
  const tu = await getTranslations("ui");
  const label = (c: Column<T>) => {
    const k = c.label ?? c.key;
    return t.has(k) ? t(k) : k;
  };
  const cell = (c: Column<T>, row: T): ReactNode => (c.render ? c.render(row) : ((row as Record<string, unknown>)[c.key] as ReactNode) ?? "—");
  if (rows.length === 0) return <p className="rounded-lg border border-line bg-paper py-10 text-center text-sm text-muted">{empty ?? tu("noResults")}</p>;
  return (
    <div className="relative overflow-hidden rounded-lg border border-line bg-paper">
      <table className="w-full text-sm">
        <thead className="hidden border-b border-line bg-ivory/60 md:table-header-group">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={`px-4 py-2.5 text-xs font-medium text-muted ${c.align === "end" ? "text-end" : "text-start"}`}>
                {label(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, i) => {
            const link = href?.(row);
            return (
              <tr key={row.id ?? i} className="block p-3 hover:bg-ivory/60 md:table-row md:p-0">
                {columns.map((c, ci) => (
                  <td key={c.key} className={`block md:table-cell md:px-4 md:py-2.5 ${c.align === "end" ? "tabular-nums md:text-end" : ""} ${ci === 0 ? "font-medium" : "text-sm"} ${c.wideOnly ? "hidden md:table-cell" : ""}`}>
                    {ci > 0 && <span className="me-2 text-xs text-muted md:hidden">{label(c)}:</span>}
                    {ci === 0 && link ? (
                      <Link href={link} className="underline-offset-4 hover:underline">
                        {cell(c, row)}
                      </Link>
                    ) : (
                      cell(c, row)
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export async function Pager({ base, query, page, pageSize, total }: { base: string; query: Query; page: number; pageSize: number; total: number }) {
  const t = await getTranslations("ui");
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return <p className="mt-3 text-xs text-muted">{t("count", { count: total })}</p>;
  return (
    <nav aria-label={t("pages")} className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-xs text-muted">{t("pageOf", { page, pages, count: total })}</span>
      <span className="flex gap-2">
        {page > 1 && (
          <Link href={hrefWith(base, query, { page: String(page - 1) })} className="rounded-md border border-line bg-paper px-3 py-1.5">
            {t("previous")}
          </Link>
        )}
        {page < pages && (
          <Link href={hrefWith(base, query, { page: String(page + 1) })} className="rounded-md border border-line bg-paper px-3 py-1.5">
            {t("next")}
          </Link>
        )}
      </span>
    </nav>
  );
}

/** Read paging and search from the URL. */
export function listQuery(sp: Query) {
  return { page: Math.max(1, Number(sp.page) || 1), pageSize: 25, q: sp.q || undefined };
}
