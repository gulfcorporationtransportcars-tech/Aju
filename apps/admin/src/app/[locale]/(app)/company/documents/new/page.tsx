import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { employees } from "@/lib/options";

export default async function NewDocumentPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  return (
    <>
      <BackLink href={sp.shipmentId ? `/shipping/${sp.shipmentId}` : "/company/documents"} />
      <PageTitle title={t("newDocument")} />
      <Card>
        <Form form="documentCreate" options={{ employees: await employees() }} defaults={{ type: sp.type, isCompanyDoc: !sp.shipmentId && !sp.employeeId, shipmentId: sp.shipmentId, employeeId: sp.employeeId }} columns={2} />
      </Card>
    </>
  );
}
