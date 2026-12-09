import { getTranslations } from "next-intl/server";
import { Card, Empty, PageTitle, StatusPill, Table } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { Budget } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("budgetsTitle") };
}

export default async function Budgets({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/budgets");
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const list = await load(locale, () => api<Budget[]>("/portal/client/media-budgets"));
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <PageTitle title={t("budgetsTitle")} subtitle={t("budgetsText")} />
      {list.length === 0 ? (
        <Card><Empty>{t("noBudgets")}</Empty></Card>
      ) : (
        <div className="space-y-6">
          {list.map((b) => (
            <Card key={b.id} title={b.name} action={b.isLow ? <StatusPill tone="warning" label={t("low")} /> : undefined}>
              <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-sm border border-line bg-line text-sm">
                {(
                  [
                    [t("toppedUp"), b.toppedUpAed],
                    [t("spent"), b.spentAed],
                    [t("balance"), b.balanceAed],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="min-w-0 bg-paper px-3 py-2">
                    <dt className="text-xs text-muted">{k}</dt>
                    <dd className="font-heading text-lg font-semibold tabular-nums">{fmt(v)}</dd>
                  </div>
                ))}
              </dl>
              <h3 className="mt-5 text-xs uppercase tracking-wide text-muted">{t("spends")}</h3>
              <Table
                empty="—"
                head={[{ label: t("date") }, { label: t("channel") }, { label: t("campaign") }, { label: t("amount"), end: true }]}
                rows={(b.spends ?? []).map((s, i) => ({ key: String(i), cells: [date(s.date, locale), te.has(s.channel) ? te(s.channel) : s.channel, s.campaign?.name ?? "—", fmt(s.amountAed)] }))}
              />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
