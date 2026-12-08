import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { customers, variants } from "@/lib/options";

export default async function NewQuotationPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const [c, v] = await Promise.all([customers(), variants()]);
  return (
    <>
      <BackLink href="/sales/quotations" />
      <PageTitle title={t("newQuotation")} subtitle={t("newOrderHelp")} />
      <Card>
        <Form form="quotationCreate" options={{ customers: c, variants: v }} defaults={{ customerId: sp.customerId }} columns={2} />
      </Card>
    </>
  );
}
