import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { logout } from "@/lib/actions";
import type { Me } from "@/lib/types";
import { visibleNav } from "@/lib/nav";
import { LocaleSwitch } from "./LocaleSwitch";
import { MobileNav } from "./MobileNav";
import { NavLinks } from "./NavLinks";
import { Wordmark } from "./Wordmark";

export async function Shell({ me, locale, pendingApprovals, unreadNotifications, children }: { me: Me; locale: string; pendingApprovals: number; unreadNotifications: number; children: ReactNode }) {
  const t = await getTranslations("common");
  const tn = await getTranslations("nav");
  const groups = visibleNav(me.permissions);
  const badges = { approvals: pendingApprovals, notifications: unreadNotifications };
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="hidden bg-noir lg:sticky lg:top-0 lg:block lg:h-dvh lg:overflow-y-auto">
        <div className="px-6 pb-6 pt-7">
          <Wordmark className="text-2xl" />
          <p className="mt-1 text-xs text-[#a39a87]">{t("appName")}</p>
        </div>
        <div className="px-3 pb-8">
          <NavLinks groups={groups} badges={badges} />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <MobileNav groups={groups} badges={badges} locale={locale} userName={me.fullName} />
            <Wordmark className="text-lg lg:hidden" />
          </div>
          <div className="flex items-center gap-2">
            <Link href="/notifications" className="relative rounded-md px-3 py-2 text-sm hover:bg-ivory" aria-label={`${tn("notifications")}${unreadNotifications ? ` (${unreadNotifications})` : ""}`}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {unreadNotifications > 0 && <span className="absolute -top-0.5 end-0.5 min-w-5 rounded-full bg-danger px-1 text-center text-[11px] font-semibold text-white">{unreadNotifications}</span>}
            </Link>
            <LocaleSwitch />
            <div className="hidden text-end sm:block">
              <p className="text-sm font-medium leading-tight">{me.fullName}</p>
              <p className="text-xs text-muted">{me.title ?? me.roleKey}</p>
            </div>
            <form action={logout} className="hidden sm:block">
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className="rounded-md px-3 py-2 text-sm text-muted hover:bg-ivory hover:text-ink">
                {t("signOut")}
              </button>
            </form>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
