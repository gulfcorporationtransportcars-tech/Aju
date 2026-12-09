import { getTranslations } from "next-intl/server";
import { Form } from "@/components/forms/Form";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { load, staffPage } from "@/lib/me";

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await staffPage(params);
  const t = await getTranslations("pages");
  const settings = await load(locale, () => api<{ key: string; value: Record<string, unknown>; updatedAt: string }[]>("/settings"));
  const wps = settings.find((s) => s.key === "hr.wps");
  return (
    <>
      <PageTitle title={t("settings")} />
      <ModuleNav module="settings" active="companySettings" />
      <Card title={t("wpsSettings")} subtitle={t("wpsSettingsHelp")}>
        <Form form="settingWps" defaults={wps?.value} columns={2} />
      </Card>
      <div className="mt-4 space-y-2">
        <p className="text-sm text-muted">{t("advancedSettingsHelp")}</p>
        {settings.map((s) => (
          <details key={s.key} className="rounded-lg border border-line bg-paper p-4">
            <summary className="cursor-pointer text-sm font-medium">
              <span dir="ltr">{s.key}</span> <span className="text-xs font-normal text-muted">· {dateTime(s.updatedAt, locale)}</span>
            </summary>
            <div className="mt-4">
              <Form form="settingJson" id={s.key} defaults={{ $: s.value }} columns={1} />
            </div>
          </details>
        ))}
      </div>
    </>
  );
}
