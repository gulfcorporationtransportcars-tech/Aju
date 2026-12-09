import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { staffRoles } from "@/lib/options";

export default async function NewUserPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  return (
    <>
      <BackLink href="/settings/users" />
      <PageTitle title={t("newUser")} subtitle={t("newUserHelp")} />
      <Card>
        <Form form="userCreate" options={{ staffRoles: await staffRoles() }} defaults={{ locale: "EN" }} columns={2} />
      </Card>
    </>
  );
}
