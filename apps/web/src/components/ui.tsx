import type { ReactNode } from "react";

/** Shared building blocks for the shop and the portals. */

export const btn = {
  primary: "inline-flex items-center justify-center gap-2 rounded-sm bg-noir px-5 py-3 text-sm font-medium tracking-wide text-gold transition hover:bg-noir-soft disabled:opacity-60",
  secondary: "inline-flex items-center justify-center gap-2 rounded-sm border border-noir px-5 py-3 text-sm font-medium tracking-wide text-ink transition hover:bg-noir hover:text-gold disabled:opacity-60",
  quiet: "inline-flex items-center justify-center gap-1 rounded-sm px-2 py-1.5 text-sm text-muted underline-offset-4 hover:text-ink hover:underline disabled:opacity-60",
  small: "inline-flex items-center justify-center rounded-sm border border-line bg-paper px-3 py-2 text-sm hover:border-gold-deep disabled:opacity-60",
};

export const input = "w-full min-w-0 rounded-sm border border-line bg-paper px-3 py-2.5 text-base text-ink placeholder:text-muted/70 focus:border-gold-deep";
export const label = "mb-1 block text-sm font-medium";

export function PageTitle({ title, subtitle, eyebrow, actions }: { title: string; subtitle?: ReactNode; eyebrow?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 sm:mb-8">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-medium uppercase tracking-[0.2em] text-gold-ink">{eyebrow}</p>}
        <h1 className="font-heading text-3xl font-semibold leading-tight sm:text-4xl">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
      </div>
      {actions}
    </div>
  );
}

export function Card({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-sm border border-line bg-paper p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          {title && <h2 className="font-heading text-xl font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const TONES = {
  neutral: "border-line text-muted",
  good: "border-good/30 bg-good-bg text-good",
  warning: "border-warning/30 bg-warning-bg text-warning",
  danger: "border-danger/30 bg-danger-bg text-danger",
} as const;
export type Tone = keyof typeof TONES;

/** Status shown with a symbol and a word, never colour alone. */
export function StatusPill({ tone, label }: { tone: Tone; label: string }) {
  const icon = tone === "good" ? "✓" : tone === "danger" ? "!" : tone === "warning" ? "◷" : "•";
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      <span aria-hidden data-icon={icon} className="before:content-[attr(data-icon)]" />
      {label}
    </span>
  );
}

/** Tone for a status value (orders, invoices, campaigns…). */
export function toneOf(status: string): Tone {
  if (["PAID", "DELIVERED", "INVOICED", "APPROVED", "ACTIVE", "LIVE", "ACCEPTED", "CONFIRMED", "COMPLETED", "CAPTURED"].includes(status)) return "good";
  if (["CANCELLED", "REJECTED", "OVERDUE", "VOID", "FAILED", "TERMINATED", "EXPIRED"].includes(status)) return "danger";
  if (["PENDING_APPROVAL", "IN_REVIEW", "CHANGES_REQUESTED", "SENT", "HELD", "UNPAID", "PARTIALLY_PAID", "ISSUED", "DRAFT", "PAUSED", "SUSPENDED"].includes(status)) return "warning";
  return "neutral";
}

export function Alert({ tone = "warning", title, children }: { tone?: Exclude<Tone, "neutral"> | "neutral"; title?: string; children?: ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`rounded-sm border px-4 py-3 text-sm ${TONES[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? "mt-1" : ""}>{children}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted">{children}</p>;
}

/** Label: value rows. */
export function Details({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs uppercase tracking-wide text-muted">{k}</dt>
            <dd className="mt-0.5 break-words">{v}</dd>
          </div>
        ))}
    </dl>
  );
}

/** A table that becomes stacked cards on phones (each cell shows its column name). */
export function Table({ head, rows, empty }: { head: { label: string; end?: boolean }[]; rows: { key: string; cells: ReactNode[] }[]; empty?: string }) {
  if (rows.length === 0 && empty) return <Empty>{empty}</Empty>;
  return (
    <div className="min-w-0">
      <table className="w-full border-collapse text-sm">
        <thead className="hidden sm:table-header-group">
          <tr className="border-b border-line text-start text-xs uppercase tracking-wide text-muted">
            {head.map((h) => (
              <th key={h.label} scope="col" className={`px-2 py-2 font-medium ${h.end ? "text-end" : "text-start"}`}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="block border-b border-line py-2 sm:table-row sm:py-0">
              {r.cells.map((c, i) => (
                <td key={i} className={`flex justify-between gap-3 px-2 py-1 sm:table-cell sm:py-2.5 ${head[i]?.end ? "sm:text-end" : ""}`}>
                  <span className="text-xs text-muted sm:hidden">{head[i]?.label}</span>
                  <span className="min-w-0 break-words text-end sm:text-[inherit]">{c}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
