import { getTranslations } from "next-intl/server";
import { Alert, btn, Card, Details, PageTitle, StatusPill, Table, toneOf } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { reorder } from "@/lib/actions/b2b";
import { aed, date } from "@/lib/format";
import { load, one, portalPage, type SearchParams } from "@/lib/me";
import type { B2bOrder } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("ordersTitle") };
}

export default async function TradeOrder({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const { locale } = await portalPage(params, "B2B_CUSTOMER", `/b2b/orders/${id}`);
  const sp = await searchParams;
  const t = await getTranslations("b2b");
  const te = await getTranslations("e");
  const o = await load(locale, () => api<B2bOrder>(`/portal/b2b/orders/${encodeURIComponent(id)}`));
  const fmt = (v: string) => aed(v, locale);
  const status = te.has(o.status) ? te(o.status) : o.status;
  return (
    <>
      <PageTitle
        title={t("orderTitle", { number: o.number })}
        subtitle={date(o.orderDate, locale, "long")}
        actions={
          <form action={reorder}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="orderId" value={o.id} />
            <button type="submit" className={btn.secondary}>{t("reorder")}</button>
          </form>
        }
      />
      {one(sp.placed) && <div className="mb-4"><Alert tone="good">{t("placed", { number: o.number, status })}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <Table
            head={[{ label: t("product") }, { label: t("qty"), end: true }, { label: t("unitPrice"), end: true }, { label: t("lineTotal"), end: true }]}
            rows={(o.lines ?? []).map((l) => ({
              key: l.id,
              cells: [
                <span key="p">
                  {l.variant.product.brand.name} {locale === "ar" && l.variant.product.nameAr ? l.variant.product.nameAr : l.variant.product.nameEn} {l.variant.sizeMl ? `${l.variant.sizeMl} ml` : ""}
                  <span className="block text-xs text-muted" dir="ltr">{l.variant.sku}</span>
                </span>,
                <span key="q" className="tabular-nums">{l.quantity}{l.deliveredQty > 0 && <span className="block text-xs text-muted">{t("delivered")}: {l.deliveredQty}</span>}</span>,
                <span key="u" className="tabular-nums">{fmt(l.unitPrice)}</span>,
                <span key="lt" className="tabular-nums">{fmt(l.lineTotal)}</span>,
              ],
            }))}
          />
          <dl className="mt-4 space-y-1 text-sm tabular-nums">
            <div className="flex justify-between"><dt>{t("subtotal")}</dt><dd>{fmt(o.subtotal)}</dd></div>
            <div className="flex justify-between"><dt>{t("vat")}</dt><dd>{fmt(o.vatAmount)}</dd></div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><dt>{t("total")}</dt><dd>{fmt(o.total)}</dd></div>
          </dl>
        </Card>
        <Card>
          <Details
            items={[
              [t("status"), <StatusPill key="s" tone={toneOf(o.status)} label={status} />],
              [t("requiredBy"), o.requiredBy ? date(o.requiredBy, locale) : null],
              [t("notes"), o.notes ? <span key="n" className="whitespace-pre-line">{o.notes}</span> : null],
              [t("deliveries"), o.deliveryNotes?.length ? o.deliveryNotes.map((d) => `${d.number} (${date(d.deliveredOn, locale)})`).join(", ") : null],
              [t("invoice"), o.invoices.length ? <span key="i">{o.invoices.map((i) => <Link key={i.id} href={`/b2b/invoices/${i.id}`} className="underline underline-offset-4" dir="ltr">{i.number}</Link>)}</span> : null],
            ]}
          />
        </Card>
      </div>
    </>
  );
}
