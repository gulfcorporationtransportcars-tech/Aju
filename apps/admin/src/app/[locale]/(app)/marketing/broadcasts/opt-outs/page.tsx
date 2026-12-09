import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { load, staffPage } from "@/lib/me";

export default async function OptOutsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const tb = await getTranslations("broadcast");
  const rows = await load(locale, () => api<{ id: string; channel: string; address: string; reason: string | null; createdAt: string }[]>("/marketing/opt-outs", { query: { pageSize: 200 } }));
  return (
    <>
      <PageTitle title={t("broadcasts")} subtitle={tb("optOutsHelp")} />
      <ModuleNav module="messages" active="optOuts" />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <DataTable rows={rows} columns={[{ key: "address", render: (o) => <span dir="ltr">{o.address}</span> }, { key: "channel", render: (o) => <EnumText value={o.channel} /> }, { key: "reason", render: (o) => o.reason ?? "—" }, { key: "createdAt", render: (o) => dateTime(o.createdAt, locale) }]} />
        {hasPermission(me.permissions, "marketing:manage") && (
          <Card title={tb("addOptOut")}>
            <Form form="optOutCreate" defaults={{ channel: "EMAIL" }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
