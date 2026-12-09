import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { staffPage } from "@/lib/me";

const REPORTS = ["profit-loss", "balance-sheet", "trial-balance", "profit-by-brand", "sales-summary"] as const;

export default async function ReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  return (
    <>
      <PageTitle title={t("reports")} subtitle={t("reportsHelp")} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((r) => (
          <Link key={r} href={`/reports/${r}`} className="rounded-lg border border-line bg-paper p-5 hover:border-gold-deep">
            <p className="font-heading text-xl font-semibold">{t(`report_${r}`)}</p>
            <p className="mt-1 text-sm text-muted">{t(`report_${r}_help`)}</p>
          </Link>
        ))}
        <Link href="/finance/receivables" className="rounded-lg border border-line bg-paper p-5 hover:border-gold-deep">
          <p className="font-heading text-xl font-semibold">{t("receivables")}</p>
          <p className="mt-1 text-sm text-muted">{t("agedShort")}</p>
        </Link>
        <Link href="/vat" className="rounded-lg border border-line bg-paper p-5 hover:border-gold-deep">
          <p className="font-heading text-xl font-semibold">{t("vat")}</p>
          <p className="mt-1 text-sm text-muted">{t("vatHelp")}</p>
        </Link>
      </div>
    </>
  );
}
