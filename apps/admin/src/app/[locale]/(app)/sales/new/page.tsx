import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { customers, variants, warehouses } from "@/lib/options";

export default async function NewOrderPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const [c, v, w] = await Promise.all([customers(), variants(), warehouses()]);
  return (
    <>
      <BackLink href="/sales" />
      <PageTitle title={t("newOrder")} subtitle={t("newOrderHelp")} />
      <Card>
        <Form form="orderCreate" options={{ customers: c, variants: v, warehouses: w }} defaults={{ customerId: sp.customerId }} columns={3} />
      </Card>
    </>
  );
}
