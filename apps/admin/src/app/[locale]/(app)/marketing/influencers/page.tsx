import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { NewButton } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { Card, PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { date, number } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface Permit {
  valid: boolean;
  daysLeft: number | null;
  reason: string | null;
}
interface Influencer {
  id: string;
  name: string;
  categories: string[];
  mediaPermitNo: string | null;
  mediaPermitExpiry: string | null;
  isActive: boolean;
  profiles: { channel: string; handle: string; followers: number }[];
  permit: Permit;
}

export default async function InfluencersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const ti = await getTranslations("influencer");
  const tc = await getTranslations("common");
  const [data, expiring] = await Promise.all([
    load(locale, () => api<Page<Influencer>>("/marketing/influencers", { query: { ...q, category: sp.category } })),
    load(locale, () => api<{ id: string; name: string; mediaPermitExpiry: string | null; permit: Permit }[]>("/marketing/influencers/permits/expiring", { query: { days: 30 } })),
  ]);
  const permitPill = (p: Permit) => <StatusPill tone={!p.valid ? "danger" : p.daysLeft !== null && p.daysLeft <= 30 ? "warning" : "good"} label={!p.valid ? ti("noPermit") : p.daysLeft !== null ? ti("permitDays", { days: tc("days", { count: p.daysLeft }) }) : ti("permitOk")} />;
  return (
    <>
      <PageTitle title={t("influencers")} subtitle={ti("help")} />
      {expiring.length > 0 && (
        <Card title={ti("expiring")} className="mb-4">
          <ul className="flex flex-wrap gap-2">
            {expiring.map((x) => (
              <li key={x.id} className="flex items-center gap-2 rounded-md border border-line px-2 py-1 text-sm">
                {x.name} {permitPill(x.permit)}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Toolbar base="/marketing/influencers" query={sp}>
        {hasPermission(me.permissions, "marketing:manage") && <NewButton href="/marketing/influencers/new" label={ti("new")} />}
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(i) => `/marketing/influencers/${i.id}`}
        columns={[
          { key: "name" },
          { key: "profiles", render: (i) => i.profiles.map((p) => `${p.handle} · ${number(p.followers, locale)}`).join(", ") || "—" },
          { key: "categories", render: (i) => i.categories.join(", ") || "—", wideOnly: true },
          { key: "mediaPermitNo", render: (i) => (i.mediaPermitNo ? `${i.mediaPermitNo}${i.mediaPermitExpiry ? ` · ${date(i.mediaPermitExpiry, locale)}` : ""}` : "—"), wideOnly: true },
          { key: "permit", render: (i) => permitPill(i.permit) },
        ]}
      />
      <Pager base="/marketing/influencers" query={sp} {...q} total={data.total} />
    </>
  );
}
