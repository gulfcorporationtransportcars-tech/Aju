"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { logout } from "@/lib/actions";
import type { NavGroup } from "@/lib/nav";
import { NavLinks } from "./NavLinks";
import { Wordmark } from "./Wordmark";

/** Phone and tablet menu: a drawer from the start side (left in English, right in Arabic). */
export function MobileNav({ groups, badges, locale, userName }: { groups: NavGroup[]; badges: Record<string, number>; locale: string; userName: string }) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="mobile-nav" className="rounded-md border border-line px-3 py-2 text-sm font-medium lg:hidden">
        {t("menu")}
      </button>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label={t("close")} className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div id="mobile-nav" role="dialog" aria-modal="true" aria-label={t("menu")} className="absolute inset-y-0 start-0 w-72 max-w-[85vw] overflow-y-auto bg-noir p-4">
            <div className="mb-6 flex items-center justify-between">
              <Wordmark className="text-xl" />
              <button type="button" onClick={() => setOpen(false)} className="rounded-md px-2 py-1 text-sm text-[#e9e3d6]">
                {t("close")}
              </button>
            </div>
            <NavLinks groups={groups} badges={badges} onNavigate={() => setOpen(false)} />
            <form action={logout} className="mt-8 border-t border-noir-soft pt-4">
              <input type="hidden" name="locale" value={locale} />
              <p className="mb-2 px-3 text-sm text-[#e9e3d6]">{userName}</p>
              <button type="submit" className="w-full rounded-md px-3 py-2 text-start text-sm text-[#e9e3d6] hover:bg-noir-soft">
                {t("signOut")}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
