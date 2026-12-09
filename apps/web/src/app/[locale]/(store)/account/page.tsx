import { getTranslations } from "next-intl/server";
import { Tabs } from "@/components/Tabs";
import { btn, Empty, PageTitle, StatusPill, toneOf } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { logout } from "@/lib/actions/auth";
import { aed, date } from "@/lib/format";
import { load, portalPage } from "@/lib/me";
import type { ShopperOrder } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "account" });
  return { title: t("title"), robots: { index: false } };
}

interface Account {
  firstName: string;
  email: string;
  loyaltyPoints: number;
  addresses: { id: string; line1: string; line2: string | null; area: string | null; city: string; emirate: string | null }[];
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await portalPage(params, "RETAIL_CUSTOMER", "/account");
  const t = await getTranslations("account");
  const ts = await getTranslations("orderStatus");
  const tc = await getTranslations("common");
  const tem = await getTranslations("emirate");
  const [acc, orders] = await Promise.all([load(locale, () => api<Account>("/store/account")), load(locale, () => api<ShopperOrder[]>("/store/account/orders"))]);
  const a = acc.addresses[0];
  return (
    <div className="mx-auto max-w-4xl px-4 pt-10 sm:px-6">
      <PageTitle
        title={t("hello", { name: acc.firstName })}
        subtitle={<span dir="ltr">{acc.email}</span>}
        actions={
          <form action={logout}>
            <input type="hidden" name="locale" value={locale} />
            <button type="submit" className={btn.small}>
              {tc("signOut")}
            </button>
          </form>
        }
      />
      <Tabs label={t("title")} active="orders" items={[{ key: "orders", href: "/account", label: t("orders") }, { key: "wishlist", href: "/account/wishlist", label: t("wishlist") }]} />
      {orders.length === 0 ? (
        <Empty>{t("noOrders")}</Empty>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {orders.map((o) => (
            <li key={o.number}>
              <Link href={`/account/orders/${o.number}`} className="flex flex-wrap items-center justify-between gap-3 py-4 hover:bg-paper">
                <span className="min-w-0">
                  <span className="block font-medium" dir="ltr">{o.number}</span>
                  <span className="text-sm text-muted">{date(o.orderDate, locale)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <StatusPill tone={toneOf(o.status)} label={ts.has(o.status) ? ts(o.status) : o.status} />
                  <span className="tabular-nums">{aed(o.total, locale)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {a && (
        <section className="mt-10 text-sm">
          <h2 className="font-heading text-2xl font-semibold">{t("address")}</h2>
          <address className="mt-2 not-italic text-muted">
            {[a.line1, a.line2].filter(Boolean).join(", ")}
            <br />
            {[a.area, a.city, a.emirate ? (tem.has(a.emirate) ? tem(a.emirate) : a.emirate) : null].filter(Boolean).join(", ")}
          </address>
        </section>
      )}
      {acc.loyaltyPoints > 0 && <p className="mt-6 text-sm">{t("points", { points: acc.loyaltyPoints })}</p>}
    </div>
  );
}
