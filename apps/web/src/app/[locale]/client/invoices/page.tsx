import { getTranslations } from "next-intl/server";
import { Card, Empty, PageTitle, StatusPill, toneOf } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("invoicesTitle") };
}

interface Invoice {
  id: string;
  number: string;
  status: string;
  issueDate: string;
  dueDate: string | null;
  servicePeriod: string | null;
  subtotal: string;
  vatAmount: string;
  total: string;
  amountPaid: string;
  lines: { description: string; quantity: string; unitPrice: string; vatAmount: string; lineTotal: string }[];
}

export default async function ClientInvoices({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/invoices");
  const t = await getTranslations("client");
  const tb = await getTranslations("b2b");
  const te = await getTranslations("e");
  const list = await load(locale, () => api<Invoice[]>("/portal/client/invoices"));
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <PageTitle title={t("invoicesTitle")} />
      {list.length === 0 ? (
        <Card><Empty>{t("noInvoices")}</Empty></Card>
      ) : (
        <div className="space-y-4">
          {list.map((i) => (
            <Card key={i.id} title={i.number} action={<StatusPill tone={toneOf(i.status)} label={te.has(i.status) ? te(i.status) : i.status} />}>
              <p className="text-xs text-muted">
                {date(i.issueDate, locale)}
                {i.servicePeriod ? ` · ${i.servicePeriod}` : ""}
                {i.dueDate ? ` · ${tb("due")}: ${date(i.dueDate, locale)}` : ""}
              </p>
              <ul className="mt-3 divide-y divide-line text-sm">
                {i.lines.map((l, k) => (
                  <li key={k} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0">{l.description}</span>
                    <span className="shrink-0 tabular-nums">{fmt(l.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-2 space-y-1 text-sm tabular-nums">
                <div className="flex justify-between"><dt>{tb("vat")}</dt><dd>{fmt(i.vatAmount)}</dd></div>
                <div className="flex justify-between font-semibold"><dt>{t("total")}</dt><dd>{fmt(i.total)}</dd></div>
                <div className="flex justify-between text-muted"><dt>{t("paid")}</dt><dd>{fmt(i.amountPaid)}</dd></div>
              </dl>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
