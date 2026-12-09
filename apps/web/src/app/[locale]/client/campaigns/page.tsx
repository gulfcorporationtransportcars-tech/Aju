import { getTranslations } from "next-intl/server";
import { Card, PageTitle, StatusPill, Table, toneOf } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { ClientCampaign } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("navCampaigns") };
}

export default async function ClientCampaigns({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/campaigns");
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const list = await load(locale, () => api<ClientCampaign[]>("/portal/client/campaigns"));
  return (
    <>
      <PageTitle title={t("navCampaigns")} />
      <Card>
        <Table
          empty={t("noCampaigns")}
          head={[{ label: t("campaign") }, { label: t("objective") }, { label: t("dates") }, { label: t("status") }, { label: t("budget"), end: true }, { label: t("spent"), end: true }]}
          rows={list.map((c) => ({
            key: c.id,
            cells: [
              <Link key="n" href={`/client/campaigns/${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.name}</Link>,
              te.has(c.objective) ? te(c.objective) : c.objective,
              t("period", { start: date(c.startDate, locale), end: date(c.endDate, locale) }),
              <StatusPill key="s" tone={toneOf(c.status)} label={te.has(c.status) ? te(c.status) : c.status} />,
              aed(c.budgetAed, locale),
              aed(c.spentAed, locale),
            ],
          }))}
        />
      </Card>
    </>
  );
}
