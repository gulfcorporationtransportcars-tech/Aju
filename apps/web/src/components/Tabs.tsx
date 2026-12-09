import { Link } from "@/i18n/navigation";

/** A row of section links; scrolls inside itself on phones (never the page). */
export function Tabs({ items, active, label }: { items: { key: string; href: string; label: string }[]; active: string; label: string }) {
  return (
    <nav aria-label={label} className="no-print -mx-4 mb-6 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1">
        {items.map((i) => (
          <li key={i.key}>
            <Link
              href={i.href}
              aria-current={i.key === active ? "page" : undefined}
              className={`-mb-px block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm ${i.key === active ? "border-gold-deep font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`}
            >
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
