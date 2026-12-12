/** Helpers shared by the logistics store actions: permissions, input normalisation, audit and ledger corrections. */
import { audit, type AuditEvent } from '@/core/audit';
import { getCurrentUser, hasRole, type Role } from '@/core/auth';
import { todayISO } from '@/core/date';
import { postLedgerMany, reverseLedgerByRef, type LedgerInput } from '@/core/ledger';
import type { Baisa, ISODate, ISODateTime, Msg } from '@/core/types';
import type { TextInput } from '../types';

/**
 * Which roles may run which group of actions. The super-admin passes every
 * check. Use the same lists in the UI: `useHasRole(LOGISTICS_ROLES.billing)`.
 */
export const LOGISTICS_ROLES = {
  /** Create, assign, dispatch, advance, deliver and cancel trips. */
  trips: ['logistics_manager', 'dispatcher'],
  /** Adjust a trip's freight charge and costs. */
  tripCosts: ['logistics_manager', 'dispatcher', 'logistics_accountant'],
  /** Vehicles, drivers, documents, fuel logs and job cards. */
  fleet: ['logistics_manager', 'fleet_supervisor'],
  /** Invoices, payments, contracts and credit terms. */
  billing: ['logistics_manager', 'logistics_accountant'],
  /** Client master data. */
  clients: ['logistics_manager', 'dispatcher', 'logistics_accountant'],
  /** Approvals: dispatch overrides. */
  approve: ['logistics_manager'],
} as const satisfies Record<string, readonly Role[]>;

/** A group of actions in `LOGISTICS_ROLES`. */
export type LogisticsPermission = keyof typeof LOGISTICS_ROLES;

/** Does the signed-in user hold one of the roles for this group of actions? */
export function can(permission: LogisticsPermission): boolean {
  return hasRole(getCurrentUser(), LOGISTICS_ROLES[permission]);
}

/** Employee id of the signed-in user (`system` when nobody is signed in). */
export function actorId(): string {
  return getCurrentUser()?.employeeId ?? 'system';
}

/** Write one logistics audit entry. */
export function record(event: Omit<AuditEvent, 'workspace'>): void {
  audit({ ...event, workspace: 'logistics' });
}

/** Normalise free text typed once (or given in both languages) to a bilingual pair; a missing side mirrors the other. */
export function bilingual(input: TextInput | null | undefined): { ar: string; en: string } {
  if (input === null || input === undefined) return { ar: '', en: '' };
  if (typeof input === 'string') {
    const text = input.trim();
    return { ar: text, en: text };
  }
  return pair(input.ar, input.en);
}

/** Normalise an `_ar` / `_en` field pair; a blank side mirrors the other. */
export function pair(ar: string | null | undefined, en: string | null | undefined): { ar: string; en: string } {
  const a = (ar ?? '').trim();
  const e = (en ?? '').trim();
  return { ar: a || e, en: e || a };
}

/** A non-negative integer number of baisa. */
export const isMoney = (value: unknown): value is Baisa => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** A finite number above zero. */
export const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** A finite number of zero or more. */
export const isNonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** A real `YYYY-MM-DD` calendar date. */
export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** A parseable ISO instant (not a bare calendar date). */
export function isInstant(value: unknown): value is ISODateTime {
  return typeof value === 'string' && value.length > 10 && Number.isFinite(Date.parse(value));
}

/** A `YYYY-MM` month key. */
export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/**
 * Take a document's postings back out of the ledger. Entries posted under the
 * document's reference are reversed; when there are none (the document
 * belongs to a period that only carries a monthly opening summary) an equal
 * and opposite credit is posted today instead, so the P&L still moves.
 */
export function reverseOrCredit(ref: string, postings: readonly LedgerInput[], memo: Msg): void {
  if (reverseLedgerByRef(ref, memo) > 0) return;
  postLedgerMany(
    postings.map((posting) => ({
      ...posting,
      date: todayISO(),
      amount: -posting.amount,
      vat: -(posting.vat ?? 0),
      memo_en: memo.en,
      memo_ar: memo.ar,
    })),
  );
}
