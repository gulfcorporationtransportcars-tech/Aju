import { getTranslations } from "next-intl/server";
import { Form } from "@/components/forms/Form";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { warehouses } from "@/lib/options";

export default async function NewStockTakePage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  return (
    <>
      <PageTitle title={t("inventory")} />
      <ModuleNav module="inventory" active="stockTake" />
      <Card title={t("stockTake")} subtitle={t("stockTakeHelp")} className="max-w-xl">
        <Form form="stockTakeStart" options={{ warehouses: await warehouses() }} columns={1} />
      </Card>
    </>
  );
}
