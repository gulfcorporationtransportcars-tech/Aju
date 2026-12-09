import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { StatusPill } from "./ui";

const GOOD = new Set(["ACTIVE", "APPROVED", "CONFIRMED", "PAID", "DELIVERED", "RECEIVED", "INVOICED", "ACCEPTED", "CLEARED", "FILED", "WON", "DONE", "VALID", "COMPLETED", "POSTED", "SENT"]);
const WARN = new Set(["PENDING", "PENDING_APPROVAL", "DRAFT", "PARTIALLY_PAID", "PARTIALLY_RECEIVED", "PARTIALLY_DELIVERED", "IN_TRANSIT", "CUSTOMS", "OUT_FOR_DELIVERY", "PICKED_UP", "REQUESTED", "DEPOSITED", "EXPIRING", "ON_HOLD", "ON_LEAVE", "UNPAID", "PROSPECT", "NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "ISSUED", "OPEN", "IN_PROGRESS"]);
const BAD = new Set(["CANCELLED", "REJECTED", "VOID", "OVERDUE", "BOUNCED", "FAILED", "RETURNED", "EXPIRED", "LOST", "BLOCKED", "SUSPENDED", "TERMINATED", "INACTIVE"]);

/** An enum value shown in the user's language, with a symbol so it never relies on colour. */
export async function Status({ value }: { value: string | null | undefined }) {
  if (!value) return <>—</>;
  const t = await getTranslations("e");
  const label = t.has(value) ? t(value) : value.replace(/_/g, " ").toLowerCase();
  return <StatusPill tone={GOOD.has(value) ? "good" : BAD.has(value) ? "danger" : WARN.has(value) ? "warning" : "neutral"} label={label} />;
}

/** Plain translated enum text (no pill), e.g. a customer type in a table. */
export async function EnumText({ value }: { value: string | null | undefined }) {
  if (!value) return <>—</>;
  const t = await getTranslations("e");
  return <>{t.has(value) ? t(value) : value.replace(/_/g, " ").toLowerCase()}</>;
}

/** Label/value pairs for a record's details. Labels are keys under "f". */
export async function Details({ items, columns = 3 }: { items: [string, ReactNode][]; columns?: 2 | 3 | 4 }) {
  const t = await getTranslations("f");
  const grid = columns === 2 ? "sm:grid-cols-2" : columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4";
  return (
    <dl className={`grid gap-x-6 gap-y-3 text-sm ${grid}`}>
      {items
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs text-muted">{t.has(k) ? t(k) : k}</dt>
            <dd className="break-words">{v === null || v === "" ? "—" : v}</dd>
          </div>
        ))}
    </dl>
  );
}

export async function BackLink({ href }: { href: string }) {
  const t = await getTranslations("common");
  return (
    <Link href={href} className="mb-3 inline-block text-sm text-muted hover:text-ink">
      <span aria-hidden className="inline-block rtl:rotate-180">←</span> {t("back")}
    </Link>
  );
}

/** Primary "New …" link button used in toolbars. */
export async function NewButton({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="rounded-md bg-noir px-4 py-2 text-sm font-medium text-gold hover:bg-noir-soft">
      + {label}
    </Link>
  );
}
