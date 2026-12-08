import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { customers, shippableOrders } from "@/lib/options";

export default async function NewShipmentPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const [o, c] = await Promise.all([shippableOrders(), customers()]);
  return (
    <>
      <BackLink href="/shipping" />
      <PageTitle title={t("newShipment")} />
      <Card>
        <Form form="shipmentCreate" options={{ orders: o, customers: c }} defaults={{ salesOrderId: sp.salesOrderId, mode: "COURIER", packages: 1 }} columns={3} />
      </Card>
    </>
  );
}
