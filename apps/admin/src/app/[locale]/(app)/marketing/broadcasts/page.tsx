import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable, listQuery, Pager } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, number } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { liveCampaigns, segments, templates } from "@/lib/options";
import type { Page } from "@/lib/types";

interface Broadcast {
  id: string;
  name: string;
  channel: string;
  status: string;
  scheduledAt: string | null;
  sentAt: string | null;
  createdAt: string;
  segment: { name: string };
  template: { name: string };
  _count: { recipients: number };
}

export default async function BroadcastsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tb = await getTranslations("broadcast");
  const manage = hasPermission(me.permissions, "marketing:manage");
  const [data, seg, tpl, live] = await Promise.all([load(locale, () => api<Page<Broadcast>>("/marketing/broadcasts", { query: { page: q.page, pageSize: q.pageSize } })), manage ? segments() : [], manage ? templates() : [], manage ? liveCampaigns() : []]);
  return (
    <>
      <PageTitle title={t("broadcasts")} subtitle={tb("help")} />
      <ModuleNav module="messages" active="broadcasts" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div>
          <DataTable
            rows={data.items}
            columns={[
              { key: "name" },
              { key: "channel", render: (b) => <EnumText value={b.channel} /> },
              { key: "audience", render: (b) => b.segment.name, wideOnly: true },
              { key: "template", render: (b) => b.template.name, wideOnly: true },
              { key: "recipients", align: "end", render: (b) => number(b._count.recipients, locale) },
              { key: "when", render: (b) => (b.sentAt ? dateTime(b.sentAt, locale) : b.scheduledAt ? dateTime(b.scheduledAt, locale) : "—") },
              { key: "status", render: (b) => (manage && (b.status === "DRAFT" || b.status === "SCHEDULED") && b._count.recipients === 0 ? <ActionButton action="broadcastSend" id={b.id} /> : <Status value={b.status} />) },
            ]}
          />
          <Pager base="/marketing/broadcasts" query={sp} {...q} total={data.total} />
          <p className="mt-3 text-xs text-muted">{tb("consentNote")}</p>
        </div>
        {manage && (
          <Card title={tb("new")}>
            <Form form="broadcastCreate" options={{ segments: seg, templates: tpl, liveCampaigns: live }} defaults={{ channel: "EMAIL" }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
