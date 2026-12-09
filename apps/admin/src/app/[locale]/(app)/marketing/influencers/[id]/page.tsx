import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date, number } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { bankAccounts, campaigns, variants, warehouses } from "@/lib/options";

interface Deal {
  id: string;
  status: string;
  campaignId: string | null;
  feeAed: string;
  productValueAed: string;
  deliverables: { channel: string; type: string; qty: number; dueDate?: string }[];
  postUrls: string[];
  impressions: number | null;
  clicks: number | null;
  conversions: number | null;
  revenueAed: string | null;
  campaign: { code: string; name: string } | null;
}
interface InfluencerDetail {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  nationality: string | null;
  mediaPermitNo: string | null;
  mediaPermitExpiry: string | null;
  categories: string[];
  ratesNote: string | null;
  notes: string | null;
  isActive: boolean;
  profiles: { id: string; channel: string; handle: string; url: string | null; followers: number; engagementRate: string | null }[];
  deals: Deal[];
  coupons: { id: string; code: string; usedCount: number }[];
  gifts: { id: string; quantity: number; costAed: string; sentOn: string }[];
  permit: { valid: boolean; daysLeft: number | null; reason: string | null };
  totals: { costAed: string; revenueAed: string; roas: string };
}

export default async function InfluencerPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const ti = await getTranslations("influencer");
  const tc = await getTranslations("common");
  const inf = await loadOr404(locale, () => api<InfluencerDetail>(`/marketing/influencers/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "marketing:manage");
  const [camps, banks, v, w] = manage ? await Promise.all([campaigns(), bankAccounts(), variants(), warehouses()]) : [[], [], [], []];
  const giftable = inf.deals.filter((d) => ["CONFIRMED", "CONTENT_SUBMITTED", "PUBLISHED", "PAID"].includes(d.status)).map((d) => ({ value: d.id, label: `${d.campaign?.code ?? "—"} · ${aed(d.feeAed, locale, { decimals: 0 })}` }));
  const p = inf.permit;
  return (
    <>
      <BackLink href="/marketing/influencers" />
      <PageTitle
        title={inf.name}
        subtitle={inf.categories.join(" · ")}
        actions={<StatusPill tone={!p.valid ? "danger" : p.daysLeft !== null && p.daysLeft <= 30 ? "warning" : "good"} label={p.valid ? `${ti("permit")} ${inf.mediaPermitNo} · ${p.daysLeft !== null ? tc("days", { count: p.daysLeft }) : ""}` : (p.reason ?? ti("noPermit"))} />}
      />
      {!p.valid && <p className="mb-4 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{ti("noPermitWarning")}</p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label={ti("cost")} value={aed(inf.totals.costAed, locale, { decimals: 0 })} note={ti("costNote")} />
        <Kpi label={ti("revenue")} value={aed(inf.totals.revenueAed, locale, { decimals: 0 })} />
        <Kpi label="ROAS" value={inf.totals.roas} tone={Number(inf.totals.costAed) ? (Number(inf.totals.roas) >= 1 ? "good" : "warning") : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={ti("profiles")} className="lg:col-span-2">
          <DataTable
            rows={inf.profiles}
            columns={[
              { key: "channel", render: (x) => <EnumText value={x.channel} /> },
              { key: "handle", render: (x) => (x.url ? <a href={x.url} target="_blank" rel="noreferrer" dir="ltr" className="text-gold-ink hover:underline">{x.handle}</a> : <span dir="ltr">{x.handle}</span>) },
              { key: "followers", align: "end", render: (x) => number(x.followers, locale) },
              { key: "engagementRate", align: "end", render: (x) => (x.engagementRate ? `${Number(x.engagementRate)}%` : "—") },
            ]}
          />
        </Card>
        <Card title={ti("contact")}>
          <Details columns={2} items={[["phone", inf.phone], ["whatsapp", inf.whatsapp], ["email", inf.email], ["nationality", inf.nationality], ["ratesNote", inf.ratesNote], ["coupons", inf.coupons.map((c) => `${c.code} (${c.usedCount})`).join(", ") || null]]} />
        </Card>
      </div>

      <Card title={ti("deals")} subtitle={ti("dealsHelp")} className="mt-4">
        {inf.deals.length === 0 && <p className="text-sm text-muted">—</p>}
        <ul className="space-y-3">
          {inf.deals.map((d) => (
            <li key={d.id} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {d.campaign ? (
                      <Link href={`/marketing/campaigns/${d.campaignId}`} className="hover:underline">
                        {d.campaign.code} · {d.campaign.name}
                      </Link>
                    ) : (
                      ti("noCampaign")
                    )}
                  </p>
                  <p className="text-xs text-muted">
                    {d.deliverables.map((x) => `${x.qty} × ${x.type} (${x.channel.toLowerCase()})${x.dueDate ? ` · ${date(x.dueDate, locale)}` : ""}`).join(", ")} · {ti("fee")} {aed(d.feeAed, locale, { decimals: 0 })}
                    {Number(d.productValueAed) ? ` · ${ti("gifts")} ${aed(d.productValueAed, locale, { decimals: 0 })}` : ""}
                  </p>
                  {d.postUrls.length > 0 && (
                    <p className="mt-1 text-xs">
                      {d.postUrls.map((u) => (
                        <a key={u} href={u} target="_blank" rel="noreferrer" dir="ltr" className="me-2 text-gold-ink hover:underline">
                          {u.replace(/^https?:\/\//, "").slice(0, 40)}
                        </a>
                      ))}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <Status value={d.status} />
                  {manage && d.status === "PROPOSED" && <ActionButton action="dealSubmit" id={d.id} />}
                  {manage && d.status === "CONFIRMED" && <ActionButton action="dealContent" id={d.id} />}
                  {manage && (d.status === "CONFIRMED" || d.status === "CONTENT_SUBMITTED") && <ActionButton action="dealPublished" id={d.id} />}
                  {manage && d.status === "PUBLISHED" && Number(d.feeAed) > 0 && <ActionButton action="dealPay" id={d.id} options={{ bankAccounts: banks }} />}
                  {manage && ["PROPOSED", "CONFIRMED", "CONTENT_SUBMITTED"].includes(d.status) && <ActionButton action="dealCancel" id={d.id} />}
                </div>
              </div>
              {(d.status === "PUBLISHED" || d.status === "PAID") && (
                <div className="mt-2 border-t border-line pt-2">
                  <p className="text-xs text-muted">
                    {ti("results", { impressions: number(d.impressions ?? 0, locale), clicks: number(d.clicks ?? 0, locale), conversions: number(d.conversions ?? 0, locale), revenue: aed(d.revenueAed ?? 0, locale, { decimals: 0 }) })}
                  </p>
                  {manage && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-gold-ink">{ti("updateResults")}</summary>
                      <div className="mt-2">
                        <Form form="dealResults" id={d.id} defaults={d as unknown as Record<string, unknown>} columns={3} compact />
                      </div>
                    </details>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        {manage && (
          <details className="mt-4 rounded-lg border border-dashed border-line p-3">
            <summary className="cursor-pointer text-sm font-medium">+ {ti("newDeal")}</summary>
            <div className="mt-3">
              <Form form="dealCreate" options={{ campaigns: camps }} defaults={{ influencerId: inf.id, deliverables: [{ channel: "INSTAGRAM", type: "REEL", qty: 1 }] }} columns={2} />
            </div>
          </details>
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={ti("giftsSent")} subtitle={ti("giftsHelp")}>
          <DataTable rows={inf.gifts} empty="—" columns={[{ key: "sentOn", render: (g) => date(g.sentOn, locale) }, { key: "quantity", align: "end" }, { key: "costAed", align: "end", render: (g) => aed(g.costAed, locale) }]} />
          {manage && giftable.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gold-ink">+ {ti("sendGift")}</summary>
              <div className="mt-3">
                <Form form="giftSend" id={inf.id} options={{ deals: giftable, variants: v, warehouses: w }} defaults={{ dealId: giftable[0]?.value, quantity: 1 }} columns={2} compact />
              </div>
            </details>
          )}
        </Card>
        {manage && (
          <Card title={ti("edit")}>
            <Form form="influencerEdit" id={inf.id} defaults={inf as unknown as Record<string, unknown>} columns={2} compact />
          </Card>
        )}
      </div>
    </>
  );
}
