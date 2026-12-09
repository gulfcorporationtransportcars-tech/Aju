import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, Empty, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { load, staffPage } from "@/lib/me";

interface Template {
  id: string;
  name: string;
  channel: string;
  locale: string;
  subject: string | null;
  body: string;
  waTemplateName: string | null;
}

export default async function TemplatesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const tb = await getTranslations("broadcast");
  const list = await load(locale, () => api<Template[]>("/marketing/templates"));
  return (
    <>
      <PageTitle title={t("broadcasts")} subtitle={tb("templatesHelp")} />
      <ModuleNav module="messages" active="templates" />
      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-3">
          {list.length === 0 && <Empty>{tb("noTemplates")}</Empty>}
          {list.map((x) => (
            <Card key={x.id} title={x.name} subtitle={`${x.locale} · ${x.waTemplateName ?? x.subject ?? ""}`} action={<EnumText value={x.channel} />}>
              <p dir={x.locale === "AR" ? "rtl" : "ltr"} className="whitespace-pre-line rounded-md bg-ivory p-3 text-start text-sm">
                {x.body}
              </p>
            </Card>
          ))}
        </div>
        {hasPermission(me.permissions, "marketing:manage") && (
          <Card title={tb("newTemplate")}>
            <Form form="templateCreate" defaults={{ channel: "EMAIL", locale: "EN" }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
