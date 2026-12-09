"use client";

import { Link, usePathname } from "@/i18n/navigation";

/** The portal's section links; the current one is marked. Scrolls inside itself on phones. */
export function PortalNav({ items, label }: { items: { href: string; label: string; badge?: number }[]; label: string }) {
  const path = usePathname();
  const current = items.filter((i) => path === i.href || path.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <nav aria-label={label} className="no-print border-b border-line bg-paper">
      <ul className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-2 sm:px-4">
        {items.map((i) => {
          const active = current?.href === i.href;
          return (
            <li key={i.href} className="shrink-0">
              <Link href={i.href} aria-current={active ? "page" : undefined} className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-sm ${active ? "border-gold-deep font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`}>
                {i.label}
                {!!i.badge && <span className="grid min-w-5 place-items-center rounded-full bg-noir px-1 text-[0.7rem] leading-5 text-gold">{i.badge}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
