import { notFound } from "next/navigation";
import { Doc, Lines, money } from "@/components/print/Doc";
import { api } from "@/lib/api";
import { load, staffPage } from "@/lib/me";
import { company } from "../../company";

interface Kpi {
  impressions: number;
  clicks: number;
  leads: number;
  spendAed: string;
  revenueAed: string;
  ctrPct: string;
  cpcAed: string;
  cplAed: string;
  roas: string;
}
interface Report {
  id: string;
  adClientId: string | null;
  period: string;
  recommendations: string | null;
  summary: { totals?: Kpi; campaigns?: (Kpi & { code: string; name: string })[] } | null;
}

/** Monthly advertising report for an agency client. */
export default async function ReportPrint({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale } = await staffPage(params);
  const { id } = await params;
  const [all, co] = await Promise.all([load(locale, () => api<Report[]>("/agency/reports")), company()]);
  const r = all.find((x) => x.id === id);
  if (!r) notFound();
  const client = r.adClientId ? await api<{ companyName: string }>(`/agency/clients/${r.adClientId}`).catch(() => null) : null;
  const k = r.summary?.totals;
  return (
    <Doc
      company={co}
      titleEn="Advertising Report"
      titleAr="تقرير الإعلانات"
      signatory={co.manager}
      meta={[
        ["Client", "العميل", client?.companyName ?? "—"],
        ["Period", "الفترة", r.period],
      ]}
    >
      {k && (
        <Lines
          head={[["Impressions", "مرات الظهور", true], ["Clicks", "النقرات", true], ["CTR", "نسبة النقر", true], ["Leads", "العملاء المحتملون", true], ["Cost per lead", "تكلفة العميل", true], ["Spend", "الإنفاق", true], ["ROAS", "العائد", true]]}
          rows={[[k.impressions.toLocaleString("en-AE"), k.clicks.toLocaleString("en-AE"), `${k.ctrPct}%`, k.leads, money(k.cplAed), money(k.spendAed), k.roas]]}
        />
      )}
      {r.summary?.campaigns && r.summary.campaigns.length > 0 && (
        <div className="mt-5">
          <Lines head={[["Campaign", "الحملة"], ["Clicks", "النقرات", true], ["Leads", "العملاء", true], ["Spend", "الإنفاق", true], ["ROAS", "العائد", true]]} rows={r.summary.campaigns.map((c) => [`${c.code} ${c.name}`, c.clicks, c.leads, money(c.spendAed), c.roas])} />
        </div>
      )}
      {r.recommendations && (
        <div className="mt-6">
          <p className="font-heading text-lg font-semibold">Recommendations / التوصيات</p>
          <p className="whitespace-pre-line">{r.recommendations}</p>
        </div>
      )}
    </Doc>
  );
}
