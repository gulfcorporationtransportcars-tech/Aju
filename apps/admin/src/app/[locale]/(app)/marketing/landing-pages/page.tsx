import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, NewButton, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, staffPage } from "@/lib/me";

interface LandingPage {
  id: string;
  slug: string;
  title: string;
  locale: string;
  status: string;
  views: number;
  updatedAt: string;
  _count: { submissions: number; leads: number };
}

export default async function LandingPagesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const tl = await getTranslations("landing");
  const manage = hasPermission(me.permissions, "marketing:manage");
  const [pages, pixels] = await Promise.all([load(locale, () => api<LandingPage[]>("/marketing/landing-pages")), load(locale, () => api<{ id: string; provider: string; pixelId: string; isActive: boolean; adClientId: string | null }[]>("/marketing/pixels"))]);
  return (
    <>
      <PageTitle title={t("landingPages")} subtitle={tl("help")} actions={manage ? <NewButton href="/marketing/landing-pages/new" label={tl("new")} /> : undefined} />
      <DataTable
        rows={pages}
        href={(p) => `/marketing/landing-pages/${p.id}`}
        columns={[
          { key: "title" },
          { key: "slug", render: (p) => <span dir="ltr">/lp/{p.slug}</span> },
          { key: "locale" },
          { key: "views", align: "end" },
          { key: "leads", align: "end", render: (p) => p._count.leads },
          { key: "conversion", align: "end", render: (p) => (p.views ? `${((p._count.submissions / p.views) * 100).toFixed(1)}%` : "—"), wideOnly: true },
          { key: "updatedAt", render: (p) => date(p.updatedAt, locale), wideOnly: true },
          { key: "status", render: (p) => <Status value={p.status} /> },
        ]}
      />
      <Card title={tl("pixels")} subtitle={tl("pixelsHelp")} className="mt-6">
        <DataTable
          rows={pixels.filter((p) => !p.adClientId)}
          empty="—"
          columns={[
            { key: "provider", render: (p) => <EnumText value={p.provider} /> },
            { key: "pixelId", render: (p) => <span dir="ltr">{p.pixelId}</span> },
            { key: "status", render: (p) => (p.isActive && manage ? <ActionButton action="pixelDelete" id={p.id} /> : <Status value={p.isActive ? "ACTIVE" : "INACTIVE"} />) },
          ]}
        />
        {manage && (
          <div className="mt-3 max-w-md">
            <Form form="pixelCreate" defaults={{ provider: "META_PIXEL" }} columns={2} compact />
          </div>
        )}
      </Card>
    </>
  );
}
