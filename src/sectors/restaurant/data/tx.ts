/**
 * Transaction engine (internal).
 *
 * Every business rule in `rules/` is written once, as a function of a `Tx`:
 * it validates, then changes a working copy of the data and records the
 * ledger postings and audit entries it wants. Nothing touches a real store
 * until the caller commits:
 *
 *  - the live store (`store.ts`) commits a successful `Tx` to Zustand, the
 *    group ledger and the audit trail;
 *  - the seed (`seed.ts`) replays the same rules against one long-lived `Tx`
 *    with a historical clock and the demo staff, so seeded orders, stock,
 *    shifts and ledger postings are consistent by construction.
 *
 * A rule that fails returns `err(code)` and its `Tx` is thrown away, so
 * actions are all-or-nothing. Rules issue document numbers only after every
 * check has passed, so a refused action never burns a number.
 */
import type { AuditAction, AuditEvent, AuditMeta } from '@/core/audit';
import type { Role } from '@/core/auth/roles';
import { fiscalYearOf, toOmanDate } from '@/core/date';
import type { LedgerInput } from '@/core/ledger';
import { err, ok, type ISODate, type ISODateTime, type Msg, type Result } from '@/core/types';
import { SECTOR, type DocPrefix } from './ledger';
import { RESTAURANT_ROLES, type RestaurantPermission } from './permissions';
import type { BranchConfig, Order, RestaurantData, Shift, StockItem, VatMode } from './types';

/** Who is acting: the signed-in user (live) or a demo staff member (seed). `id` is the employee id. */
export interface Actor {
  id: string;
  role: Role;
  name_en: string;
  name_ar: string;
}

/** The outside world as seen by a transaction. */
export interface TxEnv {
  readonly mode: 'live' | 'seed';
  now(): ISODateTime;
  actor(): Actor | null;
  vat(): VatMode;
  /** New record id. */
  id(prefix: string): string;
  /**
   * Issue the next document number of a prefix in a fiscal year; `floor` is
   * the highest sequence of that year already present in the data.
   */
  nextNumber(prefix: DocPrefix, floor: number, year: number): string;
  /**
   * Manager PIN check for on-the-spot approvals: the approving manager, `null` when the PIN is not a manager's,
   * or `'locked'` while approval by PIN is locked after too many wrong attempts.
   */
  verifyManagerPin(pin: string): Actor | null | 'locked';
}

export type LedgerEffect =
  | { kind: 'post'; input: LedgerInput }
  | {
      kind: 'reverse';
      ref: string;
      memo: Msg;
      date: ISODate;
      /**
       * Negative mirror postings to make when the ledger holds no entry for `ref` — a receipt that only a
       * summary posting covers (seeded demo receipts).
       */
      otherwise: LedgerInput[];
    };

/** Collections whose records carry an `id`. */
type IdCollection =
  | 'branches'
  | 'deliveryChannels'
  | 'categories'
  | 'modifierGroups'
  | 'items'
  | 'ingredients'
  | 'orders'
  | 'shifts'
  | 'wastage'
  | 'restocks'
  | 'compliance';

const MANAGER_ROLES: readonly Role[] = RESTAURANT_ROLES.approve;

/** Sequence part of a document number (`RC-2026-00042` → 42); 0 when it is not one of ours. */
export function docSeq(number: string | undefined, prefix: string, year: number): number {
  if (!number) return 0;
  const match = /^([A-Z]+)-(\d{4})-(\d+)$/.exec(number);
  if (!match || match[1] !== prefix || Number(match[2]) !== year) return 0;
  return Number(match[3]);
}

export class Tx {
  /** Working copy. Top-level collections are replaced on write; records are replaced, never mutated. */
  data: RestaurantData;
  readonly effects: LedgerEffect[] = [];
  readonly audits: AuditEvent[] = [];
  /** Whether the working copy differs from the base. */
  changed = false;

  constructor(
    base: RestaurantData,
    readonly env: TxEnv,
  ) {
    this.data = { ...base };
  }

  /* ------------------------------ environment ----------------------------- */

  get now(): ISODateTime {
    return this.env.now();
  }
  /** Oman calendar date of `now`. */
  get today(): ISODate {
    return toOmanDate(this.env.now());
  }
  get actor(): Actor | null {
    return this.env.actor();
  }
  /** Employee id of the acting user. */
  get userId(): string {
    return this.env.actor()?.id ?? 'system';
  }
  get vat(): VatMode {
    return this.env.vat();
  }
  id(prefix: string): string {
    return this.env.id(prefix);
  }

  /** Role check. The super-admin passes every check; nobody passes when signed out. */
  can(permission: RestaurantPermission): boolean {
    const actor = this.env.actor();
    if (!actor) return false;
    return actor.role === 'super_admin' || (RESTAURANT_ROLES[permission] as readonly Role[]).includes(actor.role);
  }

  /**
   * Manager approval: the acting user when they are a manager, otherwise the
   * manager whose PIN was keyed.
   */
  approve(managerPin?: string): Result<Actor, 'approval_required' | 'invalid_pin' | 'pin_locked'> {
    const actor = this.env.actor();
    if (actor && (actor.role === 'super_admin' || MANAGER_ROLES.includes(actor.role))) return ok(actor);
    if (!managerPin) return err('approval_required');
    const manager = this.env.verifyManagerPin(managerPin);
    if (manager === 'locked') return err('pin_locked');
    return manager ? ok(manager) : err('invalid_pin');
  }

  /* -------------------------------- reading ------------------------------- */

  branch(id: string = this.data.activeBranchId): BranchConfig | undefined {
    return this.data.branches.find((b) => b.id === id);
  }
  order(id: string): Order | undefined {
    return this.data.orders.find((o) => o.id === id);
  }
  shift(id: string): Shift | undefined {
    return this.data.shifts.find((s) => s.id === id);
  }
  openShift(branchId: string): Shift | undefined {
    return this.data.shifts.find((s) => s.branchId === branchId && s.status === 'open');
  }
  /** Stock row of an ingredient in a branch — a zero row when the branch has never held it. */
  stock(branchId: string, ingredientId: string): StockItem {
    return (
      this.data.stock.find((s) => s.branchId === branchId && s.ingredientId === ingredientId) ?? {
        branchId,
        ingredientId,
        stockQty: 0,
        minQty: 0,
        costMilli: this.data.stock.find((s) => s.ingredientId === ingredientId)?.costMilli ?? 0,
        batches: [],
      }
    );
  }

  /* -------------------------------- writing ------------------------------- */

  set<K extends keyof RestaurantData>(key: K, value: RestaurantData[K]): void {
    this.data[key] = value;
    this.changed = true;
  }

  /** Replace the record with the same id, or append it. */
  put<K extends IdCollection>(key: K, record: RestaurantData[K][number]): void {
    const list = this.data[key] as { id: string }[];
    const index = list.findIndex((r) => r.id === record.id);
    const next = index >= 0 ? list.map((r, i) => (i === index ? record : r)) : [...list, record];
    this.set(key, next as RestaurantData[K]);
  }

  putStock(item: StockItem): void {
    const list = this.data.stock;
    const index = list.findIndex((s) => s.branchId === item.branchId && s.ingredientId === item.ingredientId);
    this.set('stock', index >= 0 ? list.map((s, i) => (i === index ? item : s)) : [...list, item]);
  }

  /* -------------------------------- effects ------------------------------- */

  /** Queue a ledger posting (dated today unless `date` is given). */
  post(input: Omit<LedgerInput, 'sector' | 'source' | 'postedBy'>): void {
    if (!input.amount && !input.vat) return;
    this.effects.push({ kind: 'post', input: { date: this.today, ...input, sector: SECTOR } });
  }

  /**
   * Queue the reversal of every posting made for a document reference.
   * `mirror` lists what the document posted; it is posted negated instead when
   * the ledger holds nothing under that reference.
   */
  reverse(ref: string, memo: Msg, mirror: readonly Omit<LedgerInput, 'sector' | 'source' | 'postedBy'>[] = []): void {
    const date = this.today;
    this.effects.push({
      kind: 'reverse',
      ref,
      memo,
      date,
      otherwise: mirror
        .filter((input) => input.amount || input.vat)
        .map((input) => ({ ...input, date, sector: SECTOR, amount: -input.amount, vat: -(input.vat ?? 0), memo_en: memo.en, memo_ar: memo.ar })),
    });
  }

  /** Queue an audit entry. */
  audit(action: AuditAction, entity: string, entityId: string, summary: Msg, meta?: AuditMeta, actor?: Actor): void {
    const who = actor ?? (this.env.mode === 'seed' ? (this.env.actor() ?? undefined) : undefined);
    this.audits.push({
      action,
      entity,
      entityId,
      summary,
      workspace: SECTOR,
      ...(meta ? { meta } : {}),
      ...(who ? { actor: { id: who.id, name_en: who.name_en, name_ar: who.name_ar, role: who.role } } : {}),
      ...(this.env.mode === 'seed' ? { at: this.env.now() } : {}),
    });
  }

  /* ---------------------------- document numbers --------------------------- */

  /** Issue the next number of a prefix, continuing after the highest one present in the data. */
  nextNumber(prefix: DocPrefix): string {
    const year = fiscalYearOf(this.today);
    let floor = 0;
    const consider = (number: string | undefined) => {
      const seq = docSeq(number, prefix, year);
      if (seq > floor) floor = seq;
    };
    if (prefix === 'ORD') this.data.orders.forEach((o) => consider(o.number));
    else if (prefix === 'RC') this.data.orders.forEach((o) => consider(o.receiptNo));
    else if (prefix === 'SHF') this.data.shifts.forEach((s) => consider(s.number));
    else if (prefix === 'RST') this.data.restocks.forEach((r) => consider(r.number));
    else if (prefix === 'WST') this.data.wastage.forEach((w) => consider(w.number));
    return this.env.nextNumber(prefix, floor, year);
  }
}

/** Shorthand used by rules: the first failing check wins. */
export type Rule<T, E extends string> = (tx: Tx) => Result<T, E>;
