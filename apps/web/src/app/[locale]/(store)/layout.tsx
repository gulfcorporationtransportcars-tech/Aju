import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { Pixels } from "@/components/Pixels";
import { Footer } from "@/components/store/Footer";
import { Header } from "@/components/store/Header";
import { getMe } from "@/lib/me";
import { getCart, getCompany } from "@/lib/shop";

/** The public shop: header with the bag, footer with the company's details, and the tracking pixels. */
export default async function StoreLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [cart, me, company] = await Promise.all([getCart(), getMe(), getCompany()]);
  return (
    <>
      <Header bagCount={cart.itemCount} signedIn={me?.type === "RETAIL_CUSTOMER"} />
      <main id="main" className="min-h-[60vh]">
        {children}
      </main>
      <Footer company={company} />
      <Pixels />
    </>
  );
}
