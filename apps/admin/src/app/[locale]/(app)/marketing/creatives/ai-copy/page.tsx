import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { AiCopy } from "@/components/marketing/AiCopy";
import { PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { products } from "@/lib/options";

export default async function AiCopyPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  return (
    <>
      <BackLink href="/marketing/creatives" />
      <PageTitle title={t("aiCopy")} subtitle={t("aiCopyHelp")} />
      <AiCopy products={await products()} campaignId={sp.campaignId} />
    </>
  );
}
