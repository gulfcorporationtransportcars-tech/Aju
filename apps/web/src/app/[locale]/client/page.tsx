import { getTranslations } from "next-intl/server";
import { KpiGrid } from "@/components/portal/Kpis";
import { Alert, btn, Card, Empty, PageTitle, StatusPill, toneOf } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { Budget, ClientCampaign } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("navDashboard") };
}

interface Dashboard {
  client: { companyName: string; code: string; status: string };
  campaigns: ClientCampaign[];
  mediaBudgets: Budget[];
  designsWaitingForYou: number;
  amountDueAed: string;
  latestReport: { id: string; period: string } | null;
}

export default async function ClientHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client");
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const d = await load(locale, () => api<Dashboard>("/portal/client/dashboard"));
  const budgetLeft = d.mediaBudgets.reduce((s, b) => s + Number(b.balanceAed), 0);
  return (
    <>
      <PageTitle title={t("welcome", { company: d.client.companyName })} eyebrow={t("area")} />
      {d.designsWaitingForYou > 0 && (
        <div className="mb-6">
          <Alert tone="warning" title={t("waiting", { count: d.designsWaitingForYou })}>
            <Link href="/client/designs" className="font-medium underline underline-offset-4">
              {t("review")}
            </Link>
          </Alert>
        </div>
      )}
      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{t("due")}</p>
          <p className="mt-1 font-heading text-2xl font-semibold tabular-nums">{aed(d.amountDueAed, locale)}</p>
          <Link href="/client/invoices" className="text-xs underline underline-offset-4">{t("navInvoices")}</Link>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{t("budgetLeft")}</p>
          <p className="mt-1 font-heading text-2xl font-semibold tabular-nums">{aed(budgetLeft, locale)}</p>
          {d.mediaBudgets.some((b) => b.isLow) && <p className="text-xs text-warning">{t("low")}</p>}
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-muted">{t("navReports")}</p>
          <p className="mt-1 text-sm">{d.latestReport ? t("latestReport", { period: d.latestReport.period }) : t("noReports")}</p>
          <Link href="/client/reports" className="text-xs underline underline-offset-4">{t("navReports")}</Link>
        </Card>
      </div>
      <h2 className="mb-3 font-heading text-2xl font-semibold">{t("running")}</h2>
      {d.campaigns.length === 0 ? (
        <Card><Empty>{t("noCampaigns")}</Empty></Card>
      ) : (
        <div className="space-y-4">
          {d.campaigns.map((c) => (
            <Card key={c.id} title={c.name} action={<StatusPill tone={toneOf(c.status)} label={te.has(c.status) ? te(c.status) : c.status} />}>
              <p className="mb-3 text-sm text-muted">{t("period", { start: date(c.startDate, locale), end: date(c.endDate, locale) })}</p>
              {c.performance && <KpiGrid k={c.performance} compact />}
              <Link href={`/client/campaigns/${c.id}`} className={`${btn.quiet} mt-2`}>{t("byChannel")} <span aria-hidden className="inline-block rtl:rotate-180">→</span></Link>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
