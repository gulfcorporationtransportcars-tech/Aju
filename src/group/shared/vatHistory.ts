/**
 * The history of the VAT rate, read from the audit trail. The settings screen
 * writes an audit entry for every change of the tax settings; the finance
 * screens read those entries to know which rate was in force when a posting
 * was made, so changing the rate never rewrites the figures of earlier periods.
 */
import type { AuditEntry } from '@/core/audit';

/** Entity name of tax-settings entries in the audit trail. */
export const VAT_SETTINGS_ENTITY = 'vat_settings';

export interface VatRateChange {
  /** When the change was saved (ISO instant). */
  at: string;
  /** The rate before and after, in percent. */
  from: number;
  to: number;
}

/**
 * Every change of the VAT rate recorded in the trail, oldest first. Entries
 * that only switched VAT on or off, or changed the menu-price rule, are not
 * rate changes. (Changes old enough to have moved into the audit archive are
 * not seen here; postings made before them are then read at the oldest rate
 * the live trail knows.)
 */
export function vatRateChanges(entries: readonly AuditEntry[]): VatRateChange[] {
  const changes: VatRateChange[] = [];
  for (const entry of entries) {
    if (entry.action !== 'settings' || entry.entity !== VAT_SETTINGS_ENTITY || !entry.meta) continue;
    const from = entry.meta.previousVatRatePct;
    const to = entry.meta.vatRatePct;
    if (typeof from === 'number' && typeof to === 'number' && from !== to) changes.push({ at: entry.at, from, to });
  }
  return changes.sort((a, b) => a.at.localeCompare(b.at));
}

/** The rate in force at an instant: what the first later change replaced, or the configured rate when nothing changed since. */
export function vatRateAt(instant: string, changes: readonly VatRateChange[], configuredRate: number): number {
  for (const change of changes) {
    if (instant < change.at) return change.from;
  }
  return configuredRate;
}
