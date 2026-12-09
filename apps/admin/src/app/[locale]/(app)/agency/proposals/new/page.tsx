import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage, type SearchParams } from "@/lib/me";
import { adClients, servicePackages } from "@/lib/options";

export default async function NewProposalPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("agency");
  const [c, p] = await Promise.all([adClients(), servicePackages()]);
  return (
    <>
      <BackLink href={sp.adClientId ? `/agency/${sp.adClientId}` : "/agency/proposals"} />
      <PageTitle title={t("newProposal")} subtitle={t("newProposalHelp")} />
      <Card>
        <Form form="proposalCreate" options={{ adClients: c, packages: p }} defaults={{ adClientId: sp.adClientId, items: [{ quantity: "1" }] }} columns={2} />
      </Card>
    </>
  );
}
