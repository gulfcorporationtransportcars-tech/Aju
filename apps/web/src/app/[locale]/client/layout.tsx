import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PortalShell } from "@/components/portal/PortalShell";
import { getMe } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: { default: t("area"), template: `%s · ${t("area")} · LUXORA` }, robots: { index: false, follow: false } };
}

/** The advertising client portal (8B), on the existing /portal/client API. */
export default async function ClientLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("client");
  const me = await getMe();
  return (
    <PortalShell
      area={t("area")}
      me={me?.type === "AD_CLIENT" ? me : null}
      nav={[
        { href: "/client", label: t("navDashboard") },
        { href: "/client/campaigns", label: t("navCampaigns") },
        { href: "/client/designs", label: t("navDesigns") },
        { href: "/client/proposals", label: t("navProposals") },
        { href: "/client/contracts", label: t("navContracts") },
        { href: "/client/invoices", label: t("navInvoices") },
        { href: "/client/budgets", label: t("navBudgets") },
        { href: "/client/reports", label: t("navReports") },
        { href: "/client/bookings", label: t("navBookings") },
      ]}
    >
      {children}
    </PortalShell>
  );
}
