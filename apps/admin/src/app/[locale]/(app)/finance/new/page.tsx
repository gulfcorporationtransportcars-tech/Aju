import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { bankAccounts, customers, openBills, suppliers } from "@/lib/options";

export default async function NewPaymentPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const today = new Date().toISOString().slice(0, 10);
  const pay = sp.type === "pay";
  const banks = await bankAccounts();
  return (
    <>
      <BackLink href="/finance" />
      <PageTitle title={pay ? t("paySupplier") : t("receivePayment")} subtitle={pay ? t("paySupplierHelp") : t("receivePaymentHelp")} />
      <Card>
        {pay ? (
          <Form form="paymentMake" options={{ suppliers: await suppliers(), bankAccounts: banks, openBills: await openBills() }} defaults={{ date: today, method: "BANK_TRANSFER", currencyCode: "AED", exchangeRate: "1", supplierId: sp.supplierId }} columns={3} />
        ) : (
          <Form form="paymentReceive" options={{ customers: await customers(), bankAccounts: banks }} defaults={{ date: today, method: "BANK_TRANSFER", currencyCode: "AED", exchangeRate: "1", autoAllocate: true, customerId: sp.customerId }} columns={3} />
        )}
      </Card>
    </>
  );
}
