import { getTranslations } from "next-intl/server";
import { KpiGrid } from "@/components/portal/Kpis";
import { Card, Empty, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { Kpis } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("reportsTitle") };
}

interface Report {
  id: string;
  period: string;
  summary: { totals?: Kpis } | null;
  recommendations: string | null;
  pdfUrl: string | null;
  sentAt: string | null;
}

export default async function Reports({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/reports");
  const t = await getTranslations("client");
  const list = await load(locale, () => api<Report[]>("/portal/client/reports"));
  return (
    <>
      <PageTitle title={t("reportsTitle")} />
      {list.length === 0 ? (
        <Card><Empty>{t("noReports")}</Empty></Card>
      ) : (
        <div className="space-y-6">
          {list.map((r) => (
            <Card
              key={r.id}
              title={r.period}
              action={r.pdfUrl && /^https:\/\//.test(r.pdfUrl) ? <a href={r.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-sm underline underline-offset-4">{t("download")}</a> : undefined}
            >
              {r.sentAt && <p className="mb-3 text-xs text-muted">{date(r.sentAt, locale)}</p>}
              {r.summary?.totals && <KpiGrid k={r.summary.totals} />}
              {r.recommendations && (
                <div className="mt-4">
                  <p className="text-xs uppercase tracking-wide text-muted">{t("recommendations")}</p>
                  <p className="mt-1 whitespace-pre-line text-sm">{r.recommendations}</p>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
