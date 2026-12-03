"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import type { NavGroup } from "@/lib/nav";

/** The side menu. Highlights the section the user is in. */
export function NavLinks({ groups, badges, onNavigate }: { groups: NavGroup[]; badges: Record<string, number>; onNavigate?: () => void }) {
  const t = useTranslations("nav");
  const path = usePathname();
  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  return (
    <nav aria-label="Main" className="space-y-6">
      {groups.map((g, gi) => (
        <div key={g.key ?? gi}>
          {g.key && <p className="mb-2 px-3 text-xs font-medium uppercase tracking-wider text-[#a39a87]">{t(g.key)}</p>}
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const active = isActive(item.href);
              const badge = badges[item.key];
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm transition ${active ? "bg-noir-soft font-medium text-gold" : "text-[#e9e3d6] hover:bg-noir-soft"}`}
                  >
                    <span>{t(item.key)}</span>
                    {badge ? <span className="min-w-6 rounded-full bg-gold px-1.5 text-center text-xs font-semibold text-noir">{badge}</span> : item.step ? <span className="text-[10px] text-[#8c8372]">{item.step.replace("Step ", "")}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
