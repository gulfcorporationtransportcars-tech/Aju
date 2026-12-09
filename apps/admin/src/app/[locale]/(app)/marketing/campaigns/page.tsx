import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { CAMPAIGN_STATUSES, SEASON_KEYS } from "@/lib/forms/modules/marketing";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface Campaign {
  id: string;
  code: string;
  name: string;
  status: string;
  ownerType: string;
  objective: string;
  seasonTag: string | null;
  startDate: string | null;
  endDate: string | null;
  budgetAed: string;
  spentAed: string;
  adClient: { companyName: string } | null;
  channels: { channel: string }[];
}

export default async function CampaignsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = (CAMPAIGN_STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status : undefined;
  const ownerType = sp.ownerType === "IN_HOUSE" || sp.ownerType === "AGENCY_CLIENT" ? sp.ownerType : undefined;
  const seasonTag = (SEASON_KEYS as readonly string[]).includes(sp.seasonTag ?? "") ? sp.seasonTag : undefined;
  const data = await load(locale, () => api<Page<Campaign>>("/marketing/campaigns", { query: { ...q, status, ownerType, seasonTag } }));
  return (
    <>
      <PageTitle title={t("campaigns")} subtitle={t("campaignsHelp")} />
      <Toolbar
        base="/marketing/campaigns"
        query={sp}
        filters={[
          { name: "status", label: tf("status"), options: CAMPAIGN_STATUSES.map((v) => ({ value: v, label: te(v) })) },
          { name: "ownerType", label: tf("ownerType"), options: ["IN_HOUSE", "AGENCY_CLIENT"].map((v) => ({ value: v, label: te(v) })) },
          { name: "seasonTag", label: tf("seasonTag"), options: SEASON_KEYS.map((v) => ({ value: v, label: te(v) })) },
        ]}
      >
        {hasPermission(me.permissions, "marketing:manage") && <NewButton href="/marketing/campaigns/new" label={t("newCampaign")} />}
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(c) => `/marketing/campaigns/${c.id}`}
        columns={[
          { key: "name", render: (c) => `${c.name}` },
          { key: "code", render: (c) => <span dir="ltr">{c.code}</span>, wideOnly: true },
          { key: "ownerType", render: (c) => c.adClient?.companyName ?? "LUXORA" },
          { key: "dates", render: (c) => [c.startDate && date(c.startDate, locale), c.endDate && date(c.endDate, locale)].filter(Boolean).join(" – ") || "—" },
          { key: "seasonTag", render: (c) => <EnumText value={c.seasonTag} />, wideOnly: true },
          { key: "budgetAed", align: "end", render: (c) => (Number(c.budgetAed) ? `${aed(c.spentAed, locale, { decimals: 0 })} / ${aed(c.budgetAed, locale, { decimals: 0 })}` : aed(c.spentAed, locale, { decimals: 0 })) },
          { key: "status", render: (c) => <Status value={c.status} /> },
        ]}
      />
      <Pager base="/marketing/campaigns" query={sp} {...q} total={data.total} />
    </>
  );
}
