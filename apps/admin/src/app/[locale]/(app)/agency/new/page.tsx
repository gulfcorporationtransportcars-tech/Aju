import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { staffUsers } from "@/lib/options";

export default async function NewAdClientPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("agency");
  return (
    <>
      <BackLink href="/agency" />
      <PageTitle title={t("newClient")} />
      <Card>
        <Form form="adClientCreate" options={{ staffUsers: await staffUsers() }} defaults={{ status: "PROSPECT", emirate: "Dubai" }} columns={3} />
      </Card>
    </>
  );
}
