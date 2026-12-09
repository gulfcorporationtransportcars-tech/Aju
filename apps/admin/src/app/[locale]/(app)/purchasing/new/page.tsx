import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { suppliers, variants } from "@/lib/options";

export default async function NewPurchaseOrderPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  const [s, v] = await Promise.all([suppliers(), variants()]);
  return (
    <>
      <BackLink href="/purchasing" />
      <PageTitle title={t("newPurchaseOrder")} subtitle={t("newPurchaseOrderHelp")} />
      <Card>
        <Form form="poCreate" options={{ suppliers: s, variants: v }} defaults={{ currencyCode: "AED", exchangeRate: "1" }} columns={3} />
      </Card>
    </>
  );
}
