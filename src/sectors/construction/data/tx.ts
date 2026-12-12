/**
 * Transaction engine (internal).
 *
 * Every business rule is written once, as a function of a `Tx`: it validates,
 * then changes a working copy of the data and records the ledger postings and
 * the audit entry it wants. Nothing touches a real store until the caller
 * commits:
 *
 *  - the live store (`store.ts`) commits a successful `Tx` to Zustand, the
 *    group ledger, the audit trail and the document-number sequences;
 *  - the seed (`seed.ts`) replays the same rules against one long-lived `Tx`
 *    with a historical clock and the demo users, so seeded documents, stock,
 *    job cost and ledger postings are consistent by construction.
 *
 * A rule that fails returns `err(code)` BEFORE mutating anything, and the
 * failed `Tx` is thrown away — actions are all-or-nothing.
 */
import type { AuditAction, AuditEvent, AuditMeta } from '@/core/audit';
import type { Role } from '@/core/auth/roles';
import { fiscalYearOf } from '@/core/date';
import type { LedgerInput } from '@/core/ledger';
import { formatDocNumber } from '@/core/numbering';
import type { ISODate, ISODateTime, Msg } from '@/core/types';
import { SECTOR } from './ledger';
import type { CollectionKey, ConstructionData, VatSetting } from './types';

/** Who is acting: the signed-in user (live) or a demo user (seed). `id` is the employee id. */
export interface Actor {
  id: string;
  role: Role;
  name_en: string;
  name_ar: string;
}

/** The VAT configuration in force for a transaction (`ratePct` is 0 when VAT is disabled). */
export type VatConfig = VatSetting;

/** The outside world as seen by a transaction. */
export interface TxEnv {
  readonly mode: 'live' | 'seed';
  today(): ISODate;
  now(): ISODateTime;
  actor(): Actor | null;
  vat(): VatConfig;
  /** Last issued sequence for a document prefix in a fiscal year. */
  lastSeq(prefix: string, year: number): number;
  /** New record id. */
  id(prefix: string): string;
  /** Manager PIN check for on-the-spot approvals; `null` when the PIN is not a manager's. */
  verifyManagerPin(pin: string): Actor | null;
}

export type LedgerEffect =
  | { kind: 'post'; input: LedgerInput }
  | {
      kind: 'reverse';
      ref: string;
      memo: Msg;
      date: ISODate;
      /**
       * Negative mirror postings to make when the ledger holds no entry for `ref` — a document of an earlier
       * month that only the monthly baseline summary covers.
       */
      otherwise: LedgerInput[];
    };

/** Document-number prefixes issued by this sector (`nextDocNumber` sequences). */
export const DOC_PREFIXES = [
  'QT', 'SO', 'DC', 'SINV', 'PO', 'GRN', 'BILL', 'ADJ', 'MR', 'PEX', 'EQA', 'SWO', 'SPC', 'VO', 'PRJ',
] as const;
export type DocPrefix = (typeof DOC_PREFIXES)[number];

const MANAGER_ROLES: readonly Role[] = ['construction_manager', 'super_admin'];

/**
 * Highest sequence already carried by a document of this prefix and fiscal year in the data set. Numbers are
 * issued above BOTH this and the shared counter, so a number can never repeat even if the counter store and
 * the data ever get out of step.
 */
function highestIssued(data: ConstructionData, prefix: DocPrefix, year: number): number {
  const head = `${prefix}-${year}-`;
  let highest = 0;
  const see = (number: string): void => {
    if (!number.startsWith(head)) return;
    const seq = Number(number.slice(head.length));
    if (seq > highest) highest = seq;
  };
  switch (prefix) {
    case 'QT': for (const x of data.quotations) see(x.number); break;
    case 'SO': for (const x of data.salesOrders) see(x.number); break;
    case 'DC': for (const x of data.challans) see(x.number); break;
    case 'SINV': for (const x of data.invoices) see(x.number); break;
    case 'PO': for (const x of data.purchaseOrders) see(x.number); break;
    case 'GRN': for (const x of data.grns) see(x.number); break;
    case 'BILL': for (const x of data.supplierBills) see(x.number); break;
    case 'ADJ': for (const x of data.stockMovements) see(x.ref); break;
    case 'MR': for (const x of data.requisitions) see(x.number); break;
    case 'PEX': for (const x of data.projectCosts) see(x.ref); break;
    case 'EQA': for (const x of data.equipmentAllocations) see(x.number); break;
    case 'SWO': for (const x of data.subcontractOrders) see(x.number); break;
    case 'SPC': for (const x of data.subcontractPayments) see(x.number); break;
    case 'VO': for (const x of data.variations) see(x.number); break;
    case 'PRJ': for (const x of data.projects) see(x.code); break;
  }
  return highest;
}

type RecordOf<K extends CollectionKey> = ConstructionData[K][number];

export class Tx {
  /** Working copy. Top-level arrays are copied on first write; records are replaced, never mutated. */
  data: ConstructionData;
  readonly effects: LedgerEffect[] = [];
  readonly audits: AuditEvent[] = [];
  /** Document sequences consumed by this transaction, keyed `<prefix>-<year>`. */
  readonly sequences = new Map<string, { prefix: string; year: number; last: number }>();
  private readonly owned = new Set<CollectionKey>();

  constructor(
    base: ConstructionData,
    readonly env: TxEnv,
  ) {
    this.data = { ...base };
  }

  /* ------------------------------ environment ----------------------------- */

  get today(): ISODate {
    return this.env.today();
  }
  get now(): ISODateTime {
    return this.env.now();
  }
  get actor(): Actor | null {
    return this.env.actor();
  }
  /** Employee id of the acting user. */
  get userId(): string {
    return this.env.actor()?.id ?? 'system';
  }
  get vat(): VatConfig {
    return this.env.vat();
  }

  /** Role check. The super-admin passes every check; nobody passes when signed out. */
  can(roles: readonly Role[]): boolean {
    const actor = this.env.actor();
    return !!actor && (actor.role === 'super_admin' || roles.includes(actor.role));
  }

  /** The division manager or the group owner. */
  get isManager(): boolean {
    const actor = this.env.actor();
    return !!actor && MANAGER_ROLES.includes(actor.role);
  }

  /* --------------------------------- data --------------------------------- */

  private own<K extends CollectionKey>(key: K): RecordOf<K>[] {
    if (!this.owned.has(key)) {
      this.data[key] = [...this.data[key]] as ConstructionData[K];
      this.owned.add(key);
    }
    return this.data[key] as RecordOf<K>[];
  }

  find<K extends CollectionKey>(key: K, id: string | undefined): RecordOf<K> | undefined {
    if (!id) return undefined;
    return (this.data[key] as { id: string }[]).find((r) => r.id === id) as RecordOf<K> | undefined;
  }

  /** Append a new record. */
  add<K extends CollectionKey>(key: K, record: RecordOf<K>): void {
    this.own(key).push(record);
  }

  /** Replace the record with the same id (or append it). */
  put<K extends CollectionKey>(key: K, record: RecordOf<K>): void {
    const list = this.own(key) as { id: string }[];
    const index = list.findIndex((r) => r.id === (record as { id: string }).id);
    if (index >= 0) list[index] = record as { id: string };
    else list.push(record as { id: string });
  }

  /** Remove a record (only used to discard never-issued drafts). */
  remove<K extends CollectionKey>(key: K, id: string): void {
    const list = this.own(key) as { id: string }[];
    const index = list.findIndex((r) => r.id === id);
    if (index >= 0) list.splice(index, 1);
  }

  id(prefix: string): string {
    return this.env.id(prefix);
  }

  /**
   * Reserve the next document number (`SO-2026-00042`). The sequence is only
   * consumed when the transaction commits, so a refused action leaves no gap.
   */
  number(prefix: DocPrefix, opts: { pad?: number; date?: ISODate } = {}): string {
    const year = fiscalYearOf(opts.date ?? this.today);
    const key = `${prefix}-${year}`;
    const current = this.sequences.get(key) ?? {
      prefix,
      year,
      last: Math.max(this.env.lastSeq(prefix, year), highestIssued(this.data, prefix, year)),
    };
    current.last += 1;
    this.sequences.set(key, current);
    return formatDocNumber(prefix, year, current.last, opts.pad);
  }

  /* -------------------------------- effects ------------------------------- */

  /** Queue a group-ledger posting (sector is filled in; date defaults to the transaction day). */
  post(input: Omit<LedgerInput, 'sector'>): void {
    if (!input.amount && !input.vat) return;
    // Seeded postings are stamped with the demo user who "made" them.
    const stamp = this.env.mode === 'seed' ? { source: 'seed' as const, postedBy: this.userId } : {};
    this.effects.push({ kind: 'post', input: { date: this.today, ...stamp, ...input, sector: SECTOR } });
  }

  /**
   * Queue the reversal of every posting made for a document reference. `otherwise` are the negative postings
   * to make instead when the ledger has no entry for it (documents summarised by the opening baseline).
   */
  reverse(ref: string, memo: Msg, otherwise: readonly Omit<LedgerInput, 'sector'>[] = []): void {
    this.effects.push({
      kind: 'reverse',
      ref,
      memo,
      date: this.today,
      otherwise: otherwise
        .filter((input) => input.amount || input.vat)
        .map((input) => ({ date: this.today, memo_en: memo.en, memo_ar: memo.ar, ...input, sector: SECTOR })),
    });
  }

  /** Queue the audit entry of this action. */
  log(action: AuditAction, entity: string, entityId: string, summary: Msg, meta?: AuditMeta): void {
    const actor = this.env.actor();
    // Live entries take the signed-in user and the current time from the audit module itself.
    const stamp =
      this.env.mode === 'seed' && actor
        ? { at: this.now, actor: { id: actor.id, name_en: actor.name_en, name_ar: actor.name_ar, role: actor.role } }
        : {};
    this.audits.push({ action, entity, entityId, summary, workspace: SECTOR, ...(meta ? { meta } : {}), ...stamp });
  }
}
