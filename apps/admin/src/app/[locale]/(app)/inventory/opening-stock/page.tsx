import { getTranslations } from "next-intl/server";
import { Form } from "@/components/forms/Form";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { variants, warehouses } from "@/lib/options";

export default async function OpeningStockPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  const [v, w] = await Promise.all([variants(), warehouses()]);
  return (
    <>
      <PageTitle title={t("inventory")} />
      <ModuleNav module="inventory" active="openingStock" />
      <Card title={t("openingStock")} subtitle={t("openingStockHelp")}>
        <Form form="openingStock" options={{ variants: v, warehouses: w }} columns={1} />
      </Card>
    </>
  );
}
