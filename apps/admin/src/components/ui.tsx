import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import type { ApprovalStatus } from "@/lib/types";

export const statusTone = (s: ApprovalStatus) => (s === "APPROVED" ? "good" : s === "REJECTED" ? "danger" : s === "PENDING" ? "warning" : "neutral");

export function PageTitle({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-heading text-3xl font-semibold leading-tight sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Card({ title, subtitle, action, children, className = "" }: { title?: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-lg border border-line bg-paper p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="font-heading text-xl font-semibold">{title}</h2>}
            {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
          </div>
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

/** A KPI tile: the number is the point, so it is large; the note under it gives context. */
export function Kpi({ label, value, note, tone, href }: { label: string; value: string; note?: string; tone?: keyof typeof TONES; href?: string }) {
  const inner = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 font-heading text-[1.75rem] font-semibold leading-tight tabular-nums lining-nums">
        {value}
      </p>
      {note && <p className={`mt-2 inline-block rounded border px-1.5 py-0.5 text-xs ${TONES[tone ?? "neutral"]}`}>{note}</p>}
    </>
  );
  const cls = "block min-w-0 rounded-lg border border-line bg-paper p-4 transition";
  return href ? (
    <Link href={href} className={`${cls} hover:border-gold-deep`}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/** Status shown with a symbol and a word, never colour alone. */
export function StatusPill({ tone, label }: { tone: "good" | "warning" | "danger" | "neutral"; label: string }) {
  const icon = tone === "good" ? "✓" : tone === "danger" ? "!" : tone === "warning" ? "◷" : "•";
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {/* Drawn with CSS so the pill's text is only the word (search, copy and tests see "Paid", not "✓ Paid") */}
      <span aria-hidden data-icon={icon} className="before:content-[attr(data-icon)]" />
      {label}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted">{children}</p>;
}
