import { getTranslations } from "next-intl/server";
import { CsvUpload, QuickOrder } from "@/components/portal/TradeForms";
import { Card, PageTitle } from "@/components/ui";
import { portalPage } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: t("quickTitle") };
}

export default async function QuickOrderPage({ params }: { params: Promise<{ locale: string }> }) {
  await portalPage(params, "B2B_CUSTOMER", "/b2b/quick-order");
  const t = await getTranslations("b2b");
  return (
    <>
      <PageTitle title={t("quickTitle")} subtitle={t("quickText")} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <QuickOrder />
        </Card>
        <Card title={t("csvTitle")}>
          <p className="mb-4 text-sm text-muted">{t("csvText")}</p>
          <CsvUpload />
        </Card>
      </div>
    </>
  );
}
