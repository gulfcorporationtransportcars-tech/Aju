import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { type Block, type FormField, LandingPreview } from "@/components/marketing/LandingPreview";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { dateTime, number } from "@/lib/format";
import { load, staffPage } from "@/lib/me";
import { campaigns } from "@/lib/options";
import { notFound } from "next/navigation";

interface LandingPage {
  id: string;
  slug: string;
  title: string;
  locale: "EN" | "AR";
  campaignId: string | null;
  status: string;
  blocks: Block[];
  formFields: FormField[] | null;
  thankYouMsg: string | null;
  views: number;
  publishedAt: string | null;
  _count: { submissions: number; leads: number };
}
interface Submission {
  id: string;
  data: Record<string, unknown>;
  utmSource: string | null;
  leadId: string | null;
  createdAt: string;
}

const PUBLIC_SITE = process.env.PUBLIC_SITE_URL ?? "https://luxora.ae";

export default async function LandingPagePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const tl = await getTranslations("landing");
  // There is no single-page endpoint, so find it in the list
  const page = (await load(locale, () => api<LandingPage[]>("/marketing/landing-pages"))).find((p) => p.id === id);
  if (!page) notFound();
  const subs = await load(locale, () => api<Submission[]>(`/marketing/landing-pages/${encodeURIComponent(id)}/submissions`));
  const manage = hasPermission(me.permissions, "marketing:manage");
  const keys = (page.formFields ?? []).map((f) => f.key);
  return (
    <>
      <BackLink href="/marketing/landing-pages" />
      <PageTitle
        title={page.title}
        subtitle={`${PUBLIC_SITE}/lp/${page.slug}`}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Status value={page.status} />
            {manage && page.status !== "PUBLISHED" && <ActionButton action="landingPublish" id={page.id} />}
            {manage && page.status === "PUBLISHED" && <ActionButton action="landingUnpublish" id={page.id} />}
          </div>
        }
      />
      {page.campaignId && (
        <p className="mb-4 text-sm">
          <Link href={`/marketing/campaigns/${page.campaignId}`} className="text-gold-ink hover:underline">
            {tl("campaign")} ↗
          </Link>
        </p>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label={tl("views")} value={number(page.views, locale)} />
        <Kpi label={tl("enquiries")} value={number(page._count.submissions, locale)} note={page.views ? `${((page._count.submissions / page.views) * 100).toFixed(1)}%` : undefined} />
        <Kpi label={tl("leads")} value={number(page._count.leads, locale)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[24rem_1fr]">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">{tl("preview")}</p>
          <LandingPreview blocks={page.blocks} formFields={page.formFields ?? []} locale={page.locale} thankYou={page.thankYouMsg} />
        </div>
        <Card title={tl("submissions")} subtitle={tl("submissionsHelp")}>
          <DataTable
            rows={subs}
            href={(s) => (s.leadId ? "/crm/leads" : null)}
            empty={tl("noSubmissions")}
            columns={[
              { key: "createdAt", render: (s) => dateTime(s.createdAt, locale) },
              ...keys.slice(0, 4).map((k) => ({ key: k, label: k, render: (s: Submission) => String(s.data[k] ?? "—") })),
              { key: "utmSource", render: (s) => s.utmSource ?? "—", wideOnly: true },
            ]}
          />
        </Card>
      </div>
      {manage && (
        <Card title={tl("edit")} className="mt-4">
          <Form form="landingEdit" id={page.id} options={{ campaigns: await campaigns() }} defaults={page as unknown as Record<string, unknown>} columns={2} />
        </Card>
      )}
    </>
  );
}
