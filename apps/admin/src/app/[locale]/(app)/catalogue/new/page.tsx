import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { brands, families } from "@/lib/options";

export default async function NewProductPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("pages");
  const [b, f] = await Promise.all([brands(), families()]);
  return (
    <>
      <BackLink href="/catalogue" />
      <PageTitle title={t("newProduct")} subtitle={t("newProductHelp")} />
      <Card>
        <Form form="productCreate" options={{ brands: b, families: f }} defaults={{ kind: "FRAGRANCE", isActive: true, isPublishedB2b: true }} columns={3} />
      </Card>
    </>
  );
}
