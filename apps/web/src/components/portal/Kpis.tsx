import { getLocale, getTranslations } from "next-intl/server";
import { aed, number } from "@/lib/format";
import type { Kpis as K } from "@/lib/types";

/** Campaign results as plain figures with their names (nothing depends on colour). */
export async function KpiGrid({ k, compact = false }: { k: K; compact?: boolean }) {
  const t = await getTranslations("client");
  const locale = await getLocale();
  const items: [string, string][] = [
    [t("spend"), aed(k.spendAed, locale)],
    [t("impressions"), number(k.impressions, locale)],
    [t("clicks"), number(k.clicks, locale)],
    [t("ctr"), `${k.ctrPct}%`],
    [t("leads"), number(k.leads, locale)],
    [t("cpl"), aed(k.cplAed, locale)],
    ...(compact ? [] : ([[t("cpc"), aed(k.cpcAed, locale)], [t("conversions"), number(k.conversions, locale)], [t("roas"), `${k.roas}×`]] as [string, string][])),
  ];
  return (
    <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-line bg-line ${compact ? "sm:grid-cols-3" : "sm:grid-cols-3 lg:grid-cols-5"}`}>
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0 bg-paper px-3 py-2.5">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="font-heading text-xl font-semibold tabular-nums lining-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
