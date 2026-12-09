import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { brands, products } from "@/lib/options";

export default async function NewCampaignPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  const [b, p] = await Promise.all([brands(), products()]);
  return (
    <>
      <BackLink href="/marketing/campaigns" />
      <PageTitle title={t("newCampaign")} subtitle={t("newCampaignHelp")} />
      <Card>
        <Form form="campaignCreate" options={{ brands: b, products: p }} defaults={{ objective: "SALES", audience: "BOTH", targetMarkets: ["AE"], channels: [{ channel: "INSTAGRAM" }] }} columns={3} />
      </Card>
    </>
  );
}
