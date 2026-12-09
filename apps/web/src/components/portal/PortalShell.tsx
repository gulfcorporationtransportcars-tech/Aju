import { getLocale, getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { logout } from "@/lib/actions/auth";
import type { Me } from "@/lib/me";
import { LocaleSwitch } from "../LocaleSwitch";
import { Wordmark } from "../Wordmark";
import { PortalNav } from "./PortalNav";

/** Frame for the trade and ad-client portals: who is signed in, the sections, sign out. */
export async function PortalShell({ area, me, nav, children }: { area: string; me: Me | null; nav: { href: string; label: string; badge?: number }[]; children: ReactNode }) {
  const t = await getTranslations("portal");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  return (
    <div className="min-h-dvh bg-ivory">
      <header className="bg-noir text-ivory">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/" aria-label="LUXORA" className="shrink-0">
            <Wordmark className="text-xl" />
          </Link>
          <span className="border-s border-noir-soft ps-4 text-xs uppercase tracking-[0.2em] text-mist">{area}</span>
          <div className="ms-auto flex items-center gap-3 text-sm">
            {me && <span className="hidden max-w-48 truncate text-mist sm:inline">{t("signedInAs", { name: me.fullName })}</span>}
            <Suspense>
              <LocaleSwitch className="text-gold hover:underline" />
            </Suspense>
            {me && (
              <form action={logout}>
                <input type="hidden" name="locale" value={locale} />
                <button type="submit" className="rounded-sm border border-noir-soft px-3 py-1.5 hover:border-gold hover:text-gold">
                  {tc("signOut")}
                </button>
              </form>
            )}
          </div>
        </div>
      </header>
      {me && <PortalNav items={nav} label={t("sections")} />}
      <main id="main" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {children}
      </main>
    </div>
  );
}
