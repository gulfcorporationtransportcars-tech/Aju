import { getTranslations } from "next-intl/server";
import { AddTradeRow } from "@/components/portal/TradeForms";
import { Alert, btn, Card, Empty, input, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed } from "@/lib/format";
import { load, one, portalPage, type SearchParams } from "@/lib/me";
import type { B2bAccount, Page, TradeItem } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("navCatalogue") };
}

/** Account summary and the trade catalogue at this customer's own prices, with live stock. */
export default async function Catalogue({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await portalPage(params, "B2B_CUSTOMER", "/b2b");
  const sp = await searchParams;
  const t = await getTranslations("b2b");
  const te = await getTranslations("e");
  const q = one(sp.q)?.slice(0, 100);
  const brandId = one(sp.brandId);
  const inStock = one(sp.inStock) === "true";
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [acc, brands, list] = await Promise.all([
    load(locale, () => api<B2bAccount>("/portal/b2b/me")),
    load(locale, () => api<{ id: string; name: string }[]>("/portal/b2b/brands")),
    load(locale, () => api<Page<TradeItem>>("/portal/b2b/catalogue", { query: { q, brandId, inStock: inStock ? "true" : undefined, page, pageSize: 50 } })),
  ]);
  const fmt = (v: string) => aed(v, locale);
  const pages = Math.ceil(list.total / list.pageSize);
  const pageHref = (p: number) => `/b2b?${new URLSearchParams(Object.entries({ q, brandId, inStock: inStock ? "true" : undefined, page: String(p) }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <>
      <PageTitle title={acc.companyName} eyebrow={t("area")} subtitle={<span dir="ltr">{acc.code}</span>} />
      {acc.status !== "ACTIVE" && <div className="mb-4"><Alert tone="warning">{t("notActive")}</Alert></div>}
      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{t("creditAvailable")}</p>
          <p className="mt-1 font-heading text-2xl font-semibold tabular-nums">{acc.availableCreditAed != null ? fmt(acc.availableCreditAed) : "—"}</p>
          <p className="mt-1 text-xs text-muted">{acc.paymentTermsDays > 0 ? t("creditLimit", { amount: fmt(acc.creditLimitAed), days: acc.paymentTermsDays }) : t("cashTerms")}</p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{t("outstanding")}</p>
          <p className="mt-1 font-heading text-2xl font-semibold tabular-nums">{fmt(acc.outstandingAed)}</p>
          <p className={`mt-1 text-xs ${acc.overdueInvoices ? "text-danger" : "text-muted"}`}>{t("overdue", { count: acc.overdueInvoices })}</p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{acc.hasOwnPriceList ? t("ownList") : t("tier", { tier: acc.priceTier })}</p>
          <p className="mt-1 text-sm">{t("vatNote", { rate: acc.vatRate })}</p>
          <a href="/api/b2b/price-list" className="mt-2 inline-block text-sm font-medium underline underline-offset-4" download>
            {t("priceList")}
          </a>
        </Card>
      </div>

      <form action={`/${locale}/b2b`} className="mb-5 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-56">
          <span className="sr-only">{t("search")}</span>
          <input type="search" name="q" defaultValue={q} placeholder={t("search")} className={input} />
        </label>
        <label className="min-w-0 basis-40">
          <span className="sr-only">{t("allBrands")}</span>
          <select name="brandId" defaultValue={brandId ?? ""} className={input}>
            <option value="">{t("allBrands")}</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 py-2 text-sm">
          <input type="checkbox" name="inStock" value="true" defaultChecked={inStock} className="size-4 accent-[#0b0b0b]" />
          {t("inStockOnly")}
        </label>
        <button type="submit" className={btn.small}>
          {t("filter")}
        </button>
      </form>

      {list.items.length === 0 ? (
        <Empty>{t("noItems")}</Empty>
      ) : (
        <div className="overflow-hidden rounded-sm border border-line bg-paper">
          <table className="w-full text-sm">
            <thead className="hidden border-b border-line text-xs uppercase tracking-wide text-muted md:table-header-group">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-medium">{t("product")}</th>
                <th scope="col" className="px-3 py-2 text-start font-medium">{t("sku")}</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">{t("yourPrice")}</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">{t("rrp")}</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">{t("available")}</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">{t("add")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.items.map((i) => {
                const name = `${i.brand} ${locale === "ar" && i.nameAr ? i.nameAr : i.nameEn}${i.sizeMl ? ` ${i.sizeMl} ml` : ""}`;
                return (
                  <tr key={i.variantId} className="grid grid-cols-2 gap-x-3 gap-y-1 px-3 py-3 md:table-row md:px-0 md:py-0">
                    <td className="col-span-2 md:px-3 md:py-2.5">
                      <span className="font-medium">{name}</span>
                      {i.packType !== "RETAIL_BOX" && <span className="ms-1 text-xs text-muted">· {te.has(i.packType) ? te(i.packType) : i.packType}</span>}
                      {i.priceBreaks.length > 0 && <span className="block text-xs text-good">{i.priceBreaks.map((b) => t("breakLine", { qty: b.minQty, price: fmt(b.price) })).join(" · ")}</span>}
                    </td>
                    <td className="text-xs text-muted md:px-3 md:py-2.5" dir="ltr">
                      {i.sku}
                      {i.barcode && <span className="block">{i.barcode}</span>}
                    </td>
                    <td className="text-end font-semibold tabular-nums md:px-3 md:py-2.5" data-testid={`price-${i.sku}`}>{fmt(i.yourPriceAed)}</td>
                    <td className="text-xs text-muted md:px-3 md:py-2.5 md:text-end md:text-sm">{i.rrpAed ? <><span className="md:hidden">{t("rrp")} </span>{fmt(i.rrpAed)}</> : "—"}</td>
                    <td className={`text-end tabular-nums md:px-3 md:py-2.5 ${i.available ? "" : "text-danger"}`}>
                      <span className="md:hidden text-xs text-muted">{t("available")} </span>
                      {i.available ? (i.availableMore ? t("more", { count: i.available }) : i.available) : t("outOfStock")}
                    </td>
                    <td className="col-span-2 md:px-3 md:py-2.5">
                      <AddTradeRow variantId={i.variantId} name={name} disabled={acc.status !== "ACTIVE"} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-6 flex justify-center gap-3 text-sm">
          {page > 1 && <Link href={pageHref(page - 1)} className={btn.small}><span aria-hidden className="inline-block rtl:rotate-180">←</span></Link>}
          <span className="py-2 text-muted">{page} / {pages}</span>
          {page < pages && <Link href={pageHref(page + 1)} className={btn.small}><span aria-hidden className="inline-block rtl:rotate-180">→</span></Link>}
        </nav>
      )}
    </>
  );
}
