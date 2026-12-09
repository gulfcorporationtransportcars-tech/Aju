import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { campaigns } from "@/lib/options";

const COPY = ["headlineEn", "headlineAr", "bodyEn", "bodyAr", "ctaEn", "ctaAr", "hashtags"] as const;

export default async function NewCreativePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  // Copy chosen in the AI assistant arrives in the address and fills the form
  const fromAi = Object.fromEntries(COPY.filter((k) => sp[k]).map((k) => [k, sp[k]!.slice(0, 2000)]));
  return (
    <>
      <BackLink href={sp.campaignId ? `/marketing/campaigns/${sp.campaignId}` : "/marketing/creatives"} />
      <PageTitle title={t("newCreative")} subtitle={t("newCreativeHelp")} />
      <Card>
        <Form form="creativeCreate" options={{ campaigns: await campaigns() }} defaults={{ type: "IMAGE", campaignId: sp.campaignId, aiGenerated: sp.ai === "1", assets: [{ mimeType: "image/jpeg" }], ...fromAi }} columns={2} />
      </Card>
    </>
  );
}
