/**
 * Shared accounting core — the group ledger.
 *
 * Every financial event in every sector (freight invoice, counter sale, GRN,
 * POS receipt, fuel fill-up, IPC, wastage …) posts a ledger entry here. The
 * Group Executive Portal builds the consolidated P&L and VAT summary purely
 * from this ledger, so sector dashboards and group reports always agree.
 *
 * Rules:
 *  - `amount` is NET of VAT, in integer baisa, and positive for both revenue
 *    and costs — `kind` decides the P&L side. `vat` carries output VAT (on
 *    revenue) or recoverable input VAT (on costs).
 *  - The ledger is append-only. Correct a mistake with `reverseLedgerEntry`
 *    (which posts a negative mirror entry) — never by editing.
 *  - The one exception is `compactLedger`: a sector that posts hundreds of
 *    receipts a day may fold its old receipt-level postings into daily
 *    summaries. Every total stays exactly as it was, and the fold is audited.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { audit } from '../audit';
import { endOfMonth, fiscalMonths, fiscalYearRange, monthKey, nowISO, todayISO } from '../date';
import { seededTools, uid } from '../lib/ids';
import { persistConfig, refreshFromOtherWindows, syncAcrossTabs } from '../lib/persist';
import { percentOf, roundBaisa } from '../money';
import type { Baisa, ISODate, ISODateTime, SectorId } from '../types';

export type LedgerKind = 'revenue' | 'direct_cost' | 'overhead';

export interface LedgerCategory {
  sector: SectorId;
  code: string;
  kind: LedgerKind;
  en: string;
  ar: string;
}

export interface LedgerEntry {
  id: string;
  seq: number;
  date: ISODate;
  sector: SectorId;
  /** Category code registered with `defineLedgerCategories`. */
  category: string;
  kind: LedgerKind;
  /** Net of VAT, integer baisa. Negative only on reversals / credit notes. */
  amount: Baisa;
  /** Output VAT (revenue) or recoverable input VAT (costs). */
  vat: Baisa;
  /** Source document number, e.g. `INV-2026-00012`. */
  ref?: string;
  /** Source document type, e.g. `freight_invoice`, `pos_sale`, `grn`. */
  refType?: string;
  /** Optional analysis dimension: project code, truck plate, branch id … */
  dimension?: string;
  memo_en?: string;
  memo_ar?: string;
  /**
   * `baseline` / `seed`: opening and demo data. `live`: posted by a store
   * action. `compaction`: a daily summary written by {@link compactLedger}
   * in place of the individual postings it folded.
   */
  source: 'baseline' | 'seed' | 'live' | 'compaction';
  postedAt: ISODateTime;
  /** Employee id of whoever posted the entry; `system` for seed, baseline and summary entries. */
  postedBy?: string;
  reversalOf?: string;
  /** On a daily summary (`source: 'compaction'`): how many postings it stands for. */
  summaryOf?: number;
}

export interface LedgerInput {
  date?: ISODate;
  sector: SectorId;
  category: string;
  amount: Baisa;
  vat?: Baisa;
  ref?: string;
  refType?: string;
  dimension?: string;
  memo_en?: string;
  memo_ar?: string;
  source?: LedgerEntry['source'];
  postedBy?: string;
}

/* ------------------------------ categories ------------------------------- */

const categoryRegistry = new Map<string, LedgerCategory>();
const registryKey = (sector: SectorId, code: string) => `${sector}:${code}`;

/**
 * Register a sector's chart of P&L categories. Returns a `{ CODE: 'CODE' }`
 * map so call sites are type-checked:
 *
 * ```ts
 * export const LEDGER = defineLedgerCategories('logistics', {
 *   FREIGHT: { kind: 'revenue', en: 'Freight revenue', ar: 'إيرادات الشحن' },
 *   FUEL: { kind: 'direct_cost', en: 'Fuel', ar: 'الوقود' },
 * });
 * postLedger({ sector: 'logistics', category: LEDGER.FUEL, amount: omr(42.5) });
 * ```
 */
export function defineLedgerCategories<const T extends Record<string, { kind: LedgerKind; en: string; ar: string }>>(
  sector: SectorId,
  definitions: T,
): { readonly [K in keyof T]: K } {
  const codes = {} as { [K in keyof T]: K };
  for (const code of Object.keys(definitions) as (keyof T & string)[]) {
    const def = definitions[code]!;
    categoryRegistry.set(registryKey(sector, code), { sector, code, kind: def.kind, en: def.en, ar: def.ar });
    codes[code] = code;
  }
  return codes;
}

export function getLedgerCategory(sector: SectorId, code: string): LedgerCategory {
  return (
    categoryRegistry.get(registryKey(sector, code)) ?? {
      sector,
      code,
      kind: 'overhead',
      en: code.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
      ar: code,
    }
  );
}

export function listLedgerCategories(sector?: SectorId): LedgerCategory[] {
  const all = Array.from(categoryRegistry.values());
  return sector ? all.filter((c) => c.sector === sector) : all;
}

/* --------------------------------- store --------------------------------- */

interface LedgerState {
  entries: LedgerEntry[];
  seededKeys: string[];
}

export const useLedger = create<LedgerState>()(
  persist((): LedgerState => ({ entries: [], seededKeys: [] }), persistConfig<LedgerState>('ledger', { version: 1 })),
);
syncAcrossTabs(useLedger);

/** `postedBy` of entries no user posted: seed, baseline and summary entries. */
/** `postedBy` of seeded, baseline and compaction postings (live postings carry the signed-in user's Employee ID). */
export const SYSTEM_POSTER = 'system';

let actorResolver: () => string | undefined = () => undefined;
/** Registered by the auth module so postings record who made them. */
export function setLedgerActorResolver(resolver: () => string | undefined): void {
  actorResolver = resolver;
}

function materialise(input: LedgerInput, seq: number): LedgerEntry {
  const registered = categoryRegistry.get(registryKey(input.sector, input.category));
  if (!registered && import.meta.env?.DEV) {
    console.warn(`[ledger] category "${input.category}" is not registered for sector "${input.sector}"`);
  }
  const source = input.source ?? 'live';
  // Opening and demo data is nobody's posting: whoever happens to be signed in when a sector is first opened
  // did not post it.
  const postedBy = input.postedBy ?? (source === 'live' ? actorResolver() : SYSTEM_POSTER);
  return {
    id: uid('led'),
    seq,
    date: input.date ?? todayISO(),
    sector: input.sector,
    category: input.category,
    kind: registered?.kind ?? 'overhead',
    amount: roundBaisa(input.amount),
    vat: roundBaisa(input.vat ?? 0),
    ...(input.ref !== undefined ? { ref: input.ref } : {}),
    ...(input.refType !== undefined ? { refType: input.refType } : {}),
    ...(input.dimension !== undefined ? { dimension: input.dimension } : {}),
    ...(input.memo_en !== undefined ? { memo_en: input.memo_en } : {}),
    ...(input.memo_ar !== undefined ? { memo_ar: input.memo_ar } : {}),
    source,
    postedAt: nowISO(),
    ...(postedBy !== undefined ? { postedBy } : {}),
  };
}

/**
 * Postings are appended to the shared ledger: start from what other windows
 * of the device have posted, also when the call does not follow a user action
 * (a timer, the end of an `await`), so no window writes over another's.
 */
const catchUp = (): void => void refreshFromOtherWindows(['ledger']);

function appendInputs(inputs: readonly LedgerInput[], extra?: Partial<LedgerState>): LedgerEntry[] {
  const created: LedgerEntry[] = [];
  useLedger.setState((state) => {
    let seq = state.entries.length ? state.entries[state.entries.length - 1]!.seq : 0;
    for (const input of inputs) created.push(materialise(input, ++seq));
    return { ...state, ...extra, entries: [...state.entries, ...created] };
  });
  return created;
}

/** Post one entry to the group ledger. Zero-value postings are ignored. */
export function postLedger(input: LedgerInput): LedgerEntry | null {
  if (!input.amount && !input.vat) return null;
  catchUp();
  return appendInputs([input])[0] ?? null;
}

/** Post several entries atomically (e.g. revenue + cost of goods for one sale). */
export function postLedgerMany(inputs: readonly LedgerInput[]): LedgerEntry[] {
  const effective = inputs.filter((i) => i.amount || i.vat);
  if (!effective.length) return [];
  catchUp();
  return appendInputs(effective);
}

/** Reverse a posted entry by appending its negative mirror. */
/** How a reversal is recorded: a seeded void passes `source: 'seed'`, its date and who voided it. */
export interface ReversalOptions {
  source?: LedgerEntry['source'];
  postedBy?: string;
  date?: string;
}

export function reverseLedgerEntry(id: string, memo?: { en: string; ar: string }, opts: ReversalOptions = {}): LedgerEntry | null {
  catchUp();
  const state = useLedger.getState();
  const original = state.entries.find((e) => e.id === id);
  if (!original || state.entries.some((e) => e.reversalOf === id)) return null;
  const [entry] = appendInputs([
    {
      date: opts.date ?? todayISO(),
      ...(opts.source !== undefined ? { source: opts.source } : {}),
      ...(opts.postedBy !== undefined ? { postedBy: opts.postedBy } : {}),
      sector: original.sector,
      category: original.category,
      amount: -original.amount,
      vat: -original.vat,
      ...(original.ref !== undefined ? { ref: original.ref } : {}),
      ...(original.refType !== undefined ? { refType: original.refType } : {}),
      ...(original.dimension !== undefined ? { dimension: original.dimension } : {}),
      memo_en: memo?.en ?? `Reversal of ${original.ref ?? original.id}`,
      memo_ar: memo?.ar ?? `عكس قيد ${original.ref ?? original.id}`,
    },
  ]);
  if (!entry) return null;
  useLedger.setState((s) => ({
    entries: s.entries.map((e) => (e.id === entry.id ? { ...e, reversalOf: id, kind: original.kind } : e)),
  }));
  return useLedger.getState().entries.find((e) => e.id === entry.id) ?? null;
}

/** Reverse every live entry posted for a document reference (e.g. a voided receipt). */
export function reverseLedgerByRef(ref: string, memo?: { en: string; ar: string }, opts: ReversalOptions = {}): number {
  catchUp();
  const { entries } = useLedger.getState();
  const targets = entries.filter((e) => e.ref === ref && !e.reversalOf && !entries.some((r) => r.reversalOf === e.id));
  targets.forEach((e) => reverseLedgerEntry(e.id, memo, opts));
  return targets.length;
}

/** Post seed / opening entries exactly once (idempotent by `key`). */
export function seedLedgerOnce(key: string, inputs: readonly LedgerInput[]): void {
  catchUp();
  const state = useLedger.getState();
  if (state.seededKeys.includes(key)) return;
  appendInputs(
    inputs.filter((i) => i.amount || i.vat).map((i) => ({ ...i, source: i.source ?? 'seed' })),
    { seededKeys: [...state.seededKeys, key] },
  );
}

/* ------------------------------- compaction ------------------------------ */

/** `refType` of the summary entries written by {@link compactLedger}. */
export const DAILY_SUMMARY_REF_TYPE = 'daily_summary';

const summaryMemo = (count: number): { memo_en: string; memo_ar: string } => ({
  memo_en: `Daily summary of ${count} ${count === 1 ? 'posting' : 'postings'}`,
  memo_ar: `ملخص يومي لعدد ${count} من القيود`,
});

/**
 * Fold receipt-level postings into daily summaries, so a sector that posts
 * hundreds of small documents a day does not grow the ledger without bound.
 *
 * Every entry of `sector` whose `refType` is listed and whose `date` is
 * earlier than `before` (reversal entries included) is replaced by ONE
 * summary entry per (`date`, `category`, `kind`, `dimension`): `amount` and
 * `vat` are the exact integer sums, `refType` is `daily_summary`, there is no
 * `ref`, `source` is `compaction`, `postedBy` is `system` and `summaryOf` is
 * the number of postings it stands for. Totals by sector, category, kind,
 * date and fiscal year are therefore identical before and after, and
 * `profitAndLoss`, `totalsByCategory`, `monthlyProfitAndLoss` and
 * `ledgerFiscalYears` read a summary like any other entry.
 *
 * Summaries are never folded into each other across days, and running the
 * same compaction twice changes nothing. Postings that turn up later for a
 * day that already has a summary (a back-dated entry, or the reversal of a
 * posting that was folded earlier) are added to that day's summary.
 *
 * One audit entry records how many postings were folded into how many
 * summaries; none is written when nothing was folded.
 *
 * IMPORTANT — which `refTypes` a sector may list. After compaction the
 * individual postings of a document are gone: `reverseLedgerByRef(ref)`
 * finds nothing and returns 0. List a `refType` only if the sector's own
 * void / refund logic copes with that, by posting mirror entries when
 * nothing could be reversed (the restaurant POS does: refunding a receipt
 * that has no ledger entries posts negative mirror entries). A reversal is
 * only folded together with the posting it reverses, so a document can never
 * be reversed twice because of a compaction.
 */
export function compactLedger(opts: { sector: SectorId; refTypes: readonly string[]; before: ISODate }): {
  removed: number;
  added: number;
} {
  const { sector, before } = opts;
  const refTypes = new Set(opts.refTypes);
  // Usually run by a start-up or end-of-day routine, not by a user action: start from what other windows have posted.
  refreshFromOtherWindows(['ledger', 'audit']);
  const state = useLedger.getState();
  const isSummary = (entry: LedgerEntry) => entry.source === 'compaction';

  const folding = new Map<string, LedgerEntry>();
  for (const entry of state.entries) {
    if (entry.sector === sector && !isSummary(entry) && entry.refType !== undefined && refTypes.has(entry.refType) && entry.date < before) {
      folding.set(entry.id, entry);
    }
  }
  // A reversal whose original stays in the ledger stays too: without it the original would look un-reversed.
  const present = new Set(state.entries.map((entry) => entry.id));
  for (let settled = false; !settled; ) {
    settled = true;
    for (const entry of folding.values()) {
      if (entry.reversalOf !== undefined && present.has(entry.reversalOf) && !folding.has(entry.reversalOf)) {
        folding.delete(entry.id);
        settled = false;
      }
    }
  }
  if (folding.size === 0) return { removed: 0, added: 0 };

  interface Group {
    date: ISODate;
    category: string;
    kind: LedgerKind;
    dimension: string | undefined;
    amount: Baisa;
    vat: Baisa;
    count: number;
  }
  const keyOf = (entry: Pick<LedgerEntry, 'date' | 'category' | 'kind' | 'dimension'>) =>
    JSON.stringify([entry.date, entry.category, entry.kind, entry.dimension ?? null]);
  const groups = new Map<string, Group>();
  for (const entry of folding.values()) {
    const key = keyOf(entry);
    const group = groups.get(key);
    if (group) {
      group.amount += entry.amount;
      group.vat += entry.vat;
      group.count += 1;
    } else {
      groups.set(key, {
        date: entry.date,
        category: entry.category,
        kind: entry.kind,
        dimension: entry.dimension,
        amount: entry.amount,
        vat: entry.vat,
        count: 1,
      });
    }
  }

  // The day may already have a summary from an earlier run: add to it instead of writing a second one.
  const existing = new Map<string, LedgerEntry>();
  for (const entry of state.entries) {
    if (entry.sector === sector && isSummary(entry) && !existing.has(keyOf(entry))) existing.set(keyOf(entry), entry);
  }
  const postedAt = nowISO();
  let seq = state.entries.length ? state.entries[state.entries.length - 1]!.seq : 0;
  const updated = new Map<string, LedgerEntry>();
  const created: LedgerEntry[] = [];
  for (const [key, group] of groups) {
    const prior = existing.get(key);
    if (prior) {
      const count = (prior.summaryOf ?? 1) + group.count;
      updated.set(prior.id, { ...prior, amount: prior.amount + group.amount, vat: prior.vat + group.vat, summaryOf: count, ...summaryMemo(count), postedAt });
    } else {
      created.push({
        id: uid('led'),
        seq: ++seq,
        date: group.date,
        sector,
        category: group.category,
        kind: group.kind,
        amount: group.amount,
        vat: group.vat,
        refType: DAILY_SUMMARY_REF_TYPE,
        ...(group.dimension !== undefined ? { dimension: group.dimension } : {}),
        ...summaryMemo(group.count),
        source: 'compaction',
        postedAt,
        postedBy: SYSTEM_POSTER,
        summaryOf: group.count,
      });
    }
  }

  useLedger.setState((current) => ({
    ...current,
    entries: [...current.entries.filter((entry) => !folding.has(entry.id)).map((entry) => updated.get(entry.id) ?? entry), ...created],
  }));

  const removed = folding.size;
  const summaries = groups.size;
  audit({
    action: 'post',
    entity: 'ledger',
    workspace: sector,
    summary: {
      en: `Folded ${removed} ledger ${removed === 1 ? 'posting' : 'postings'} dated before ${before} into ${summaries} daily ${summaries === 1 ? 'summary' : 'summaries'}; totals are unchanged`,
      ar: `دمج عدد ${removed} من قيود الدفتر المؤرخة قبل ${before} في عدد ${summaries} من الملخصات اليومية دون تغيير في الإجماليات`,
    },
    meta: { removed, added: created.length, updated: updated.size, before, refTypes: Array.from(refTypes).sort().join(',') },
  });
  return { removed, added: created.length };
}

/* ------------------------------- baseline -------------------------------- */

export interface BaselineLine {
  category: string;
  /** Typical monthly net amount in baisa. */
  monthly: Baisa;
  /** 12 multipliers, January → December. Defaults to flat. */
  seasonality?: readonly number[];
  /** Whether VAT applies to this line (output VAT for revenue, input VAT for costs). */
  vatable?: boolean;
  /** Random month-to-month variation, e.g. 0.08 = ±8 %. Default 0.06. */
  jitter?: number;
}

/**
 * Generate month-end summary postings for the months BEFORE the current month,
 * so a freshly seeded demo has a full fiscal-year history. The current month is
 * left to the sector's own detailed seed documents.
 */
export function buildMonthlyBaseline(opts: {
  sector: SectorId;
  lines: readonly BaselineLine[];
  /** How many past months to generate. Default 23 (covers the prior FY too). */
  monthsBack?: number;
  /** Year-on-year growth, e.g. 0.12 = prior-year months are ~12 % lower. */
  yearlyGrowth?: number;
  vatRatePct?: number;
  seed?: number;
}): LedgerInput[] {
  const { sector, lines, monthsBack = 23, yearlyGrowth = 0.1, vatRatePct = 5, seed = 7 } = opts;
  const tools = seededTools(seed);
  const today = todayISO();
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const inputs: LedgerInput[] = [];
  for (let back = monthsBack; back >= 1; back--) {
    const monthIndex = currentMonth - 1 - back;
    const year = currentYear + Math.floor(monthIndex / 12);
    const month = ((monthIndex % 12) + 12) % 12;
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    const date = endOfMonth(`${key}-01`);
    const growth = Math.pow(1 + yearlyGrowth, (year - currentYear) + (month - (currentMonth - 1)) / 12);
    for (const line of lines) {
      const season = line.seasonality?.[month] ?? 1;
      const jitter = line.jitter ?? 0.06;
      const amount = roundBaisa(line.monthly * season * growth * (1 + tools.float(-jitter, jitter)));
      if (amount <= 0) continue;
      inputs.push({
        date,
        sector,
        category: line.category,
        amount,
        vat: line.vatable ? percentOf(amount, vatRatePct) : 0,
        refType: 'monthly_summary',
        memo_en: 'Monthly summary (opening data)',
        memo_ar: 'ملخص شهري (بيانات افتتاحية)',
        source: 'baseline',
      });
    }
  }
  return inputs;
}

/* -------------------------------- reporting ------------------------------ */

export interface LedgerFilter {
  sector?: SectorId;
  from?: ISODate;
  to?: ISODate;
  kind?: LedgerKind;
}

export interface ProfitAndLoss {
  revenue: Baisa;
  directCost: Baisa;
  grossProfit: Baisa;
  overhead: Baisa;
  /** directCost + overhead */
  expenses: Baisa;
  netProfit: Baisa;
  grossMarginPct: number;
  netMarginPct: number;
  outputVat: Baisa;
  inputVat: Baisa;
  netVatPayable: Baisa;
}

export function filterLedger(entries: readonly LedgerEntry[], filter: LedgerFilter = {}): LedgerEntry[] {
  return entries.filter(
    (e) =>
      (!filter.sector || e.sector === filter.sector) &&
      (!filter.kind || e.kind === filter.kind) &&
      (!filter.from || e.date >= filter.from) &&
      (!filter.to || e.date <= filter.to),
  );
}

export function profitAndLoss(entries: readonly LedgerEntry[], filter: LedgerFilter = {}): ProfitAndLoss {
  let revenue = 0;
  let directCost = 0;
  let overhead = 0;
  let outputVat = 0;
  let inputVat = 0;
  for (const e of filterLedger(entries, filter)) {
    if (e.kind === 'revenue') {
      revenue += e.amount;
      outputVat += e.vat;
    } else {
      if (e.kind === 'direct_cost') directCost += e.amount;
      else overhead += e.amount;
      inputVat += e.vat;
    }
  }
  const grossProfit = revenue - directCost;
  const netProfit = grossProfit - overhead;
  return {
    revenue,
    directCost,
    grossProfit,
    overhead,
    expenses: directCost + overhead,
    netProfit,
    grossMarginPct: revenue ? (grossProfit / revenue) * 100 : 0,
    netMarginPct: revenue ? (netProfit / revenue) * 100 : 0,
    outputVat,
    inputVat,
    netVatPayable: outputVat - inputVat,
  };
}

export interface CategoryTotal extends LedgerCategory {
  amount: Baisa;
  vat: Baisa;
  count: number;
}

/** Totals per category, largest first within each kind. */
export function totalsByCategory(entries: readonly LedgerEntry[], filter: LedgerFilter = {}): CategoryTotal[] {
  const map = new Map<string, CategoryTotal>();
  for (const e of filterLedger(entries, filter)) {
    const key = registryKey(e.sector, e.category);
    let row = map.get(key);
    if (!row) {
      row = { ...getLedgerCategory(e.sector, e.category), kind: e.kind, amount: 0, vat: 0, count: 0 };
      map.set(key, row);
    }
    row.amount += e.amount;
    row.vat += e.vat;
    row.count += 1;
  }
  const order: Record<LedgerKind, number> = { revenue: 0, direct_cost: 1, overhead: 2 };
  return Array.from(map.values()).sort((a, b) => order[a.kind] - order[b.kind] || b.amount - a.amount);
}

export interface MonthlyPnl extends ProfitAndLoss {
  /** `YYYY-MM` */
  month: string;
}

/** Twelve P&L rows for a fiscal year (January → December). */
export function monthlyProfitAndLoss(entries: readonly LedgerEntry[], fy: number, sector?: SectorId): MonthlyPnl[] {
  const { start, end } = fiscalYearRange(fy);
  const scoped = filterLedger(entries, { ...(sector ? { sector } : {}), from: start, to: end });
  const buckets = new Map<string, LedgerEntry[]>();
  for (const e of scoped) {
    const key = monthKey(e.date);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(e);
    else buckets.set(key, [e]);
  }
  return fiscalMonths(fy).map((month) => ({ month, ...profitAndLoss(buckets.get(month) ?? []) }));
}

/** Fiscal years that have at least one posting, newest first. */
export function ledgerFiscalYears(entries: readonly LedgerEntry[]): number[] {
  const years = new Set<number>();
  for (const e of entries) years.add(Number(e.date.slice(0, 4)));
  return Array.from(years).sort((a, b) => b - a);
}

/** Reactive ledger entries. */
export function useLedgerEntries(): LedgerEntry[] {
  return useLedger((s) => s.entries);
}
