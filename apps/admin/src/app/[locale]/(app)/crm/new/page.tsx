import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { priceLists, staffUsers } from "@/lib/options";

export default async function NewCustomerPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  const [pl, users] = await Promise.all([priceLists(), staffUsers()]);
  return (
    <>
      <BackLink href="/crm" />
      <PageTitle title={t("newCustomer")} subtitle={t("newCustomerHelp")} />
      <Card>
        <Form form="customerCreate" options={{ priceLists: pl, staffUsers: users }} defaults={{ type: "RETAILER", status: "ACTIVE", priceTier: "C", countryCode: "AE", emirate: "Dubai", currencyCode: "AED", paymentTermsDays: 0 }} columns={3} />
      </Card>
    </>
  );
}
