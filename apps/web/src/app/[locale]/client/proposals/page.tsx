import { getTranslations } from "next-intl/server";
import { Alert, btn, Card, Empty, input, PageTitle, StatusPill, toneOf } from "@/components/ui";
import { api } from "@/lib/api";
import { acceptProposal, declineProposal } from "@/lib/actions/client";
import { aed, date } from "@/lib/format";
import { load, one, portalPage, type SearchParams } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("proposalsTitle") };
}

interface Proposal {
  id: string;
  number: string;
  status: string;
  brief: string;
  objectives: string | null;
  validUntil: string | null;
  subtotal: string;
  vatAmount: string;
  total: string;
  mediaBudgetAed: string;
  items: { description: string; quantity: string; unitPrice: string; lineTotal: string }[];
}

export default async function Proposals({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/proposals");
  const sp = await searchParams;
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const tb = await getTranslations("b2b");
  const list = await load(locale, () => api<Proposal[]>("/portal/client/proposals"));
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <PageTitle title={t("proposalsTitle")} />
      {one(sp.declined) && <div className="mb-4"><Alert tone="neutral">{t("declined")}</Alert></div>}
      {list.length === 0 ? (
        <Card><Empty>{t("noProposals")}</Empty></Card>
      ) : (
        <div className="space-y-6">
          {list.map((p) => (
            <Card key={p.id} title={p.number} action={<StatusPill tone={toneOf(p.status)} label={te.has(p.status) ? te(p.status) : p.status} />}>
              <p className="whitespace-pre-line text-sm">{p.brief}</p>
              {p.validUntil && <p className="mt-1 text-xs text-muted">{date(p.validUntil, locale)}</p>}
              <p className="mt-4 text-xs uppercase tracking-wide text-muted">{t("items")}</p>
              <ul className="mt-1 divide-y divide-line text-sm">
                {p.items.map((i, k) => (
                  <li key={k} className="flex justify-between gap-3 py-2">
                    <span>{Number(i.quantity) > 1 ? `${Number(i.quantity)} × ` : ""}{i.description}</span>
                    <span className="tabular-nums">{fmt(i.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-2 space-y-1 text-sm tabular-nums">
                <div className="flex justify-between"><dt>{tb("vat")}</dt><dd>{fmt(p.vatAmount)}</dd></div>
                <div className="flex justify-between font-semibold"><dt>{t("total")}</dt><dd>{fmt(p.total)}</dd></div>
              </dl>
              {Number(p.mediaBudgetAed) > 0 && <p className="mt-2 text-xs text-muted">{t("mediaBudget", { amount: fmt(p.mediaBudgetAed) })}</p>}
              {p.status === "SENT" && (
                <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-4">
                  <form action={acceptProposal}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="id" value={p.id} />
                    <button type="submit" className={btn.primary}>{t("accept")}</button>
                  </form>
                  <form action={declineProposal} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="id" value={p.id} />
                    <label className="block">
                      <span className="mb-1 block text-xs text-muted">{t("reason")}</span>
                      <input name="reason" maxLength={1000} className={input} />
                    </label>
                    <button type="submit" className={btn.secondary}>{t("decline")}</button>
                  </form>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
