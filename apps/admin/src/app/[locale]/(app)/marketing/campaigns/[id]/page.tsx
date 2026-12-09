import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ComplianceChecklist, type ComplianceCheck } from "@/components/marketing/ComplianceChecklist";
import { Card, Kpi, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date, number } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { bankAccounts, brands, products } from "@/lib/options";
import type { Performance } from "../../types";

interface CampaignDetail {
  id: string;
  code: string;
  name: string;
  status: string;
  ownerType: string;
  objective: string;
  audience: string;
  targetMarkets: string[];
  description: string | null;
  seasonTag: string | null;
  startDate: string | null;
  endDate: string | null;
  budgetAed: string;
  spentAed: string;
  approvedAt: string | null;
  adClient: { id: string; companyName: string } | null;
  channels: { channel: string; budgetAed: string }[];
  brands: { brandId: string; brand: { id: string; name: string; adLogoPermission: boolean } }[];
  products: { productId: string; product: { id: string; nameEn: string } }[];
  creatives: { id: string; title: string; type: string; status: string; version: number }[];
  complianceChecks: (ComplianceCheck & { id: string; checkedAt: string })[];
  influencerDeals: { id: string; status: string; feeAed: string; influencer: { id: string; name: string; mediaPermitNo: string | null; mediaPermitExpiry: string | null } }[];
  promotions: { id: string; name: string; type: string; value: string | null; isActive: boolean }[];
  landingPages: { id: string; slug: string; title: string; status: string; views: number }[];
  performance: Performance;
}
interface Spend {
  id: string;
  channel: string;
  date: string;
  amountAed: string;
  source: string;
  reference: string | null;
}
interface UtmLink {
  id: string;
  destination: string;
  source: string;
  medium: string;
  content: string | null;
  shortCode: string;
  clicks: number;
  url: string;
}

const STEPS = ["DRAFT", "COMPLIANCE_CHECK", "PENDING_APPROVAL", "APPROVED", "LIVE", "COMPLETED"] as const;
const PUBLIC_SITE = process.env.PUBLIC_SITE_URL ?? "https://luxora.ae";

export default async function CampaignPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const tc = await getTranslations("campaign");
  const te = await getTranslations("e");
  const enc = encodeURIComponent(id);
  const [c, spend, links] = await Promise.all([
    loadOr404(locale, () => api<CampaignDetail>(`/marketing/campaigns/${enc}`)),
    loadOr404(locale, () => api<Spend[]>(`/marketing/campaigns/${enc}/spend`)),
    loadOr404(locale, () => api<UtmLink[]>(`/marketing/campaigns/${enc}/utm-links`)),
  ]);
  const manage = hasPermission(me.permissions, "marketing:manage");
  const editable = c.status === "DRAFT" || c.status === "COMPLIANCE_CHECK";
  const spendable = ["APPROVED", "LIVE", "PAUSED", "COMPLETED"].includes(c.status);
  const latest = c.complianceChecks[0] ?? null;
  // The check's notes hold the person's note followed by every problem found, one per line
  const problems = latest && latest.result === "FAILED" ? (latest.notes ?? "").split("\n").filter(Boolean) : [];
  const totals = c.performance.totals;
  const fmt = (v: string) => aed(v, locale, { decimals: 0 });
  const channelOptions = (c.channels.length ? c.channels.map((x) => x.channel) : ["INSTAGRAM", "FACEBOOK", "TIKTOK", "GOOGLE_ADS"]).map((v) => ({ value: v, label: te(v) }));
  const [banks, b, p] = await Promise.all([manage && spendable ? bankAccounts() : [], manage && editable ? brands() : [], manage && editable ? products() : []]);
  const stepIndex = STEPS.indexOf(c.status as (typeof STEPS)[number]);
  const budgetPct = Number(c.budgetAed) > 0 ? Math.round((Number(c.spentAed) / Number(c.budgetAed)) * 100) : null;

  return (
    <>
      <BackLink href="/marketing/campaigns" />
      <PageTitle
        title={c.name}
        subtitle={`${c.code} · ${c.adClient?.companyName ?? "LUXORA"}`}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Status value={c.status} />
            {manage && c.status === "COMPLIANCE_CHECK" && latest?.result === "PASSED" && <ActionButton action="campaignSubmit" id={c.id} />}
            {manage && (c.status === "APPROVED" || c.status === "PAUSED") && <ActionButton action="campaignLaunch" id={c.id} />}
            {manage && c.status === "LIVE" && <ActionButton action="campaignPause" id={c.id} />}
            {manage && ["LIVE", "PAUSED", "APPROVED"].includes(c.status) && <ActionButton action="campaignComplete" id={c.id} />}
            {manage && ["DRAFT", "COMPLIANCE_CHECK", "APPROVED", "PAUSED"].includes(c.status) && <ActionButton action="campaignCancel" id={c.id} />}
          </div>
        }
      />

      {/* Where the campaign is in its life: draft → checked → Manager → approved → live → done */}
      {c.status !== "CANCELLED" && c.status !== "PAUSED" && (
        <ol aria-label={tc("progress")} className="mb-5 grid grid-cols-3 gap-1 text-xs sm:grid-cols-6">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === stepIndex ? "step" : undefined} className={`rounded-md border px-2 py-1.5 text-center ${i < stepIndex ? "border-good/30 bg-good-bg text-good" : i === stepIndex ? "border-gold-deep bg-paper font-semibold text-ink" : "border-line text-muted"}`}>
              {i < stepIndex ? "✓ " : ""}
              {tc(`step_${s}`)}
            </li>
          ))}
        </ol>
      )}
      {c.status === "PENDING_APPROVAL" && <p className="mb-4 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{tc("waiting")}</p>}
      {c.status === "COMPLIANCE_CHECK" && latest?.result === "PASSED" && <p className="mb-4 rounded-md bg-good-bg px-3 py-2 text-sm text-good">✓ {tc("readyToSend")}</p>}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={tc("spent")} value={fmt(c.spentAed)} note={Number(c.budgetAed) ? tc("ofBudget", { budget: fmt(c.budgetAed), pct: budgetPct ?? 0 }) : undefined} tone={budgetPct !== null && budgetPct > 100 ? "danger" : budgetPct !== null && budgetPct >= 90 ? "warning" : undefined} />
        <Kpi label={tc("revenue")} value={fmt(totals.revenueAed)} note={`ROAS ${totals.roas}`} tone={Number(totals.spendAed) > 0 ? (Number(totals.roas) >= 1 ? "good" : "warning") : undefined} />
        <Kpi label={tc("reach")} value={number(totals.impressions, locale)} note={`${number(totals.clicks, locale)} ${tc("clicks")} · CTR ${totals.ctrPct}%`} />
        <Kpi label={tc("leads")} value={number(totals.leads, locale)} note={`CPL ${fmt(totals.cplAed)} · ${tc("orders", { count: c.performance.attribution.orders })}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <Card title={tc("compliance")} subtitle={latest ? tc("checkedOn", { date: date(latest.checkedAt, locale) }) : tc("complianceHelp")}>
          <ComplianceChecklist check={latest} problems={problems} />
          {manage && editable && (
            <div className="mt-4 border-t border-line pt-4">
              <Form form="complianceRun" id={c.id} columns={1} compact />
            </div>
          )}
        </Card>
        <Card title={tc("details")}>
          <Details
            columns={2}
            items={[
              ["objective", <EnumText key="o" value={c.objective} />],
              ["audience", <EnumText key="a" value={c.audience} />],
              ["seasonTag", <EnumText key="s" value={c.seasonTag} />],
              ["dates", [c.startDate && date(c.startDate, locale), c.endDate && date(c.endDate, locale)].filter(Boolean).join(" – ") || null],
              ["targetMarkets", c.targetMarkets.join(", ")],
              ["approvedAt", c.approvedAt ? date(c.approvedAt, locale) : null],
            ]}
          />
          <p className="mt-3 text-xs text-muted">{tc("brands")}</p>
          <ul className="mt-1 flex flex-wrap gap-1">
            {c.brands.map((x) => (
              <li key={x.brandId}>
                <StatusPill tone={x.brand.adLogoPermission ? "good" : "danger"} label={x.brand.name} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">{tc("products")}</p>
          <p className="text-sm">{c.products.map((x) => x.product.nameEn).join(", ") || "—"}</p>
          {c.description && <p className="mt-3 text-sm text-muted">{c.description}</p>}
        </Card>
      </div>

      <Card title={tc("byChannel")} subtitle={tc("byChannelHelp")} className="mt-4">
        <DataTable
          rows={c.performance.byChannel.map((r) => ({ ...r, id: r.channel }))}
          empty={tc("noResults")}
          columns={[
            { key: "channel", render: (r) => <EnumText value={r.channel} /> },
            { key: "impressions", align: "end", render: (r) => number(r.impressions, locale) },
            { key: "clicks", align: "end", render: (r) => number(r.clicks, locale) },
            { key: "ctrPct", align: "end", render: (r) => `${r.ctrPct}%` },
            { key: "cpcAed", align: "end", render: (r) => aed(r.cpcAed, locale), wideOnly: true },
            { key: "leads", align: "end" },
            { key: "spendAed", align: "end", render: (r) => fmt(r.spendAed) },
            { key: "revenueAed", align: "end", render: (r) => fmt(r.revenueAed) },
            { key: "roas", align: "end", render: (r) => <strong>{r.roas}</strong> },
          ]}
        />
        {manage && (
          <div className="mt-4 space-y-2">
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium">{tc("enterResults")}</summary>
              <div className="mt-3">
                <Form form="metricsAdd" id={c.id} options={{ campaignChannels: channelOptions }} defaults={{ rows: [{ date: new Date().toISOString().slice(0, 10) }] }} columns={1} />
              </div>
            </details>
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium">{tc("importCsv")}</summary>
              <div className="mt-3">
                <Form form="metricsCsv" id={c.id} options={{ campaignChannels: channelOptions }} columns={1} />
              </div>
            </details>
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-medium">{tc("creditSale")}</summary>
              <div className="mt-3">
                <Form form="attributionAdd" id={c.id} defaults={{ kind: "ORDER" }} columns={2} />
              </div>
            </details>
          </div>
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={tc("adSpend")} subtitle={tc("adSpendHelp")}>
          <DataTable
            rows={spend}
            empty={tc("noSpend")}
            columns={[
              { key: "date", render: (s) => date(s.date, locale) },
              { key: "channel", render: (s) => <EnumText value={s.channel} /> },
              { key: "reference", render: (s) => s.reference ?? s.source },
              { key: "amountAed", align: "end", render: (s) => aed(s.amountAed, locale) },
            ]}
          />
          {manage && spendable && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gold-ink">+ {tc("recordSpend")}</summary>
              <div className="mt-3">
                <Form form="spendRecord" id={c.id} options={{ campaignChannels: channelOptions, bankAccounts: banks }} defaults={{ date: new Date().toISOString().slice(0, 10) }} columns={2} compact />
              </div>
            </details>
          )}
          {manage && !spendable && <p className="mt-3 text-xs text-muted">{tc("spendAfterApproval")}</p>}
        </Card>
        <Card
          title={tc("creatives")}
          action={manage ? <Link href={`/marketing/creatives/new?campaignId=${c.id}`} className="text-xs text-gold-ink hover:underline">+ {tc("newCreative")}</Link> : undefined}
        >
          <DataTable rows={c.creatives} href={(x) => `/marketing/creatives/${x.id}`} empty={tc("noCreatives")} columns={[{ key: "title", render: (x) => `${x.title} (v${x.version})` }, { key: "type", render: (x) => <EnumText value={x.type} /> }, { key: "status", render: (x) => <Status value={x.status} /> }]} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title={tc("influencers")}>
          <DataTable
            rows={c.influencerDeals}
            href={(d) => `/marketing/influencers/${d.influencer.id}`}
            empty="—"
            columns={[{ key: "name", render: (d) => d.influencer.name }, { key: "feeAed", align: "end", render: (d) => fmt(d.feeAed) }, { key: "status", render: (d) => <Status value={d.status} /> }]}
          />
        </Card>
        <Card title={tc("offers")}>
          <DataTable rows={c.promotions} href={() => "/marketing/promotions"} empty="—" columns={[{ key: "name" }, { key: "type", render: (x) => <EnumText value={x.type} /> }]} />
        </Card>
        <Card title={tc("landingPages")}>
          <DataTable rows={c.landingPages} href={(x) => `/marketing/landing-pages/${x.id}`} empty="—" columns={[{ key: "title" }, { key: "views", align: "end" }, { key: "status", render: (x) => <Status value={x.status} /> }]} />
        </Card>
      </div>

      <Card title={tc("trackingLinks")} subtitle={tc("trackingLinksHelp")} className="mt-4">
        <DataTable
          rows={links}
          empty="—"
          columns={[
            { key: "source", render: (l) => `${l.source} / ${l.medium}${l.content ? ` / ${l.content}` : ""}` },
            { key: "shortLink", render: (l) => <span dir="ltr" className="select-all font-mono text-xs">{`${PUBLIC_SITE}/go/${l.shortCode}`}</span> },
            { key: "destination", render: (l) => <span dir="ltr" className="break-all text-xs text-muted">{l.url}</span>, wideOnly: true },
            { key: "clicks", align: "end" },
          ]}
        />
        {manage && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-gold-ink">+ {tc("newLink")}</summary>
            <div className="mt-3">
              <Form form="utmCreate" id={c.id} columns={3} compact />
            </div>
          </details>
        )}
      </Card>

      {manage && editable && (
        <Card title={tc("editCampaign")} subtitle={tc("editResets")} className="mt-4">
          <Form
            form="campaignEdit"
            id={c.id}
            options={{ brands: b, products: p }}
            defaults={{ ...c, brandIds: c.brands.map((x) => x.brandId), productIds: c.products.map((x) => x.productId), channels: c.channels.map((x) => ({ channel: x.channel, budgetAed: x.budgetAed })) }}
            columns={3}
          />
        </Card>
      )}
    </>
  );
}
