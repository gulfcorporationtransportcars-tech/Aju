import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";

export default async function NewInfluencerPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("influencer");
  return (
    <>
      <BackLink href="/marketing/influencers" />
      <PageTitle title={t("new")} subtitle={t("newHelp")} />
      <Card>
        <Form form="influencerCreate" defaults={{ isActive: true, profiles: [{ channel: "INSTAGRAM" }] }} columns={3} />
      </Card>
    </>
  );
}
