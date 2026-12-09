import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { staffPage } from "@/lib/me";
import { campaigns } from "@/lib/options";

/** A starting layout: hero, a short text and an enquiry form that creates a CRM lead. */
const STARTER = {
  locale: "EN",
  blocks: [
    { type: "hero", props: { headline: "Trade prices for UAE retailers", text: "100% original fragrances, with supplier invoices.", buttonText: "Ask for the price list" } },
    { type: "text", props: { headline: "Why LUXORA", text: "Designer and niche brands, delivered across the UAE." } },
    { type: "form", props: { headline: "Get in touch", buttonText: "Send" } },
  ],
  formFields: [
    { key: "businessName", labelEn: "Business name", labelAr: "اسم النشاط التجاري", type: "text", required: true },
    { key: "contactName", labelEn: "Your name", labelAr: "الاسم", type: "text", required: true },
    { key: "phone", labelEn: "Mobile", labelAr: "الجوال", type: "phone", required: true },
    { key: "email", labelEn: "Email", labelAr: "البريد الإلكتروني", type: "email", required: false },
  ],
};

export default async function NewLandingPage({ params }: { params: Promise<{ locale: string }> }) {
  await staffPage(params);
  const t = await getTranslations("landing");
  return (
    <>
      <BackLink href="/marketing/landing-pages" />
      <PageTitle title={t("new")} subtitle={t("newHelp")} />
      <Card>
        <Form form="landingCreate" options={{ campaigns: await campaigns() }} defaults={STARTER} columns={2} />
      </Card>
    </>
  );
}
