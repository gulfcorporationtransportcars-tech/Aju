import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { requireStaff } from "@/lib/me";
import { staffUsers } from "@/lib/options";

export default async function NewEmployeePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale);
  const t = await getTranslations("pages");
  return (
    <>
      <BackLink href="/hr" />
      <PageTitle title={t("newEmployee")} />
      <Card>
        <Form form="hrEmployeeCreate" options={{ staffUsers: await staffUsers() }} columns={3} />
      </Card>
    </>
  );
}
