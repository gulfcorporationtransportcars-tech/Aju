import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PortalShell } from "@/components/portal/PortalShell";
import { api } from "@/lib/api";
import { getMe } from "@/lib/me";
import type { B2bCart } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "b2b" });
  return { title: { default: t("area"), template: `%s · ${t("area")} · LUXORA` }, robots: { index: false, follow: false } };
}

/** The wholesale portal. Each page checks the user is a trade customer; this frames them. */
export default async function B2bLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("b2b");
  const me = await getMe();
  const trade = me?.type === "B2B_CUSTOMER" ? me : null;
  const cart = trade ? await api<B2bCart>("/portal/b2b/cart").catch(() => null) : null;
  return (
    <PortalShell
      area={t("area")}
      me={trade}
      nav={[
        { href: "/b2b", label: t("navCatalogue") },
        { href: "/b2b/quick-order", label: t("navQuick") },
        { href: "/b2b/cart", label: t("navCart"), badge: cart?.lines.length },
        { href: "/b2b/orders", label: t("navOrders") },
        { href: "/b2b/invoices", label: t("navInvoices") },
        { href: "/b2b/statement", label: t("navStatement") },
      ]}
    >
      {children}
    </PortalShell>
  );
}
