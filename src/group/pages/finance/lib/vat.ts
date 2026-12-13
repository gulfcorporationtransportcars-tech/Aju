/**
 * VAT summary derived from the group ledger: output VAT on revenue postings,
 * recoverable input VAT on cost postings, per period and per sector.
 *
 * It is a management summary. Two ledger conventions shape it:
 *  - a posting without VAT (salaries, exempt or out-of-scope items, anything
 *    posted while VAT was switched off) is not part of a taxable base;
 *  - stock purchases post their input VAT with a zero amount (the cost reaches
 *    the P&L when the stock is sold or used), so their taxable value is worked
 *    back from the VAT at the rate in force when they were posted.
 */
import { addDays } from '@/core/date';
import type { LedgerEntry } from '@/core/ledger';
import { roundBaisa } from '@/core/money';
import { SECTOR_IDS } from '@/core/sectors';
import type { Baisa, ISODate, SectorId } from '@/core/types';
import { vatRateAt, type VatRateChange } from '@/group/shared/vatHistory';
import { clipMonth, fiscalQuarters, type DateRange, type Quarter } from './period';

export interface VatFigures {
  /** Net revenue of postings that carry output VAT. */
  taxableSales: Baisa;
  outputVat: Baisa;
  /** Net costs of postings that carry input VAT, including the derived value of VAT-only postings. */
  taxablePurchases: Baisa;
  inputVat: Baisa;
  /** Output VAT − input VAT: positive is payable, negative refundable. */
  netVat: Baisa;
  /** Net revenue posted without VAT. */
  salesWithoutVat: Baisa;
  /** Net costs posted without VAT. */
  costsWithoutVat: Baisa;
  /** Input VAT posted without a net amount (stock purchases). */
  vatOnlyInput: Baisa;
  /** Taxable value worked back from `vatOnlyInput` at the rate of each posting (part of `taxablePurchases`). */
  derivedPurchases: Baisa;
  count: number;
}

interface Accumulator {
  taxableSales: number;
  outputVat: number;
  ledgerPurchases: number;
  inputVat: number;
  salesWithoutVat: number;
  costsWithoutVat: number;
  vatOnlyInput: number;
  derivedPurchases: number;
  count: number;
}

const blank = (): Accumulator => ({
  taxableSales: 0,
  outputVat: 0,
  ledgerPurchases: 0,
  inputVat: 0,
  salesWithoutVat: 0,
  costsWithoutVat: 0,
  vatOnlyInput: 0,
  derivedPurchases: 0,
  count: 0,
});

/**
 * The rate VAT-only postings are worked back at: one rate for every posting,
 * or a function giving the rate that was in force when a posting was made
 * (see {@link rateWhenPosted}), so a later change of the rate leaves the
 * figures of earlier periods as they were.
 */
export type RateSource = number | ((entry: LedgerEntry) => number);

/**
 * The rate in force when each posting was made, from the rate changes the
 * audit trail recorded. A daily summary stands for postings of its own day,
 * so it is read at the end of that day rather than at the time it was folded.
 */
export function rateWhenPosted(changes: readonly VatRateChange[], configuredRate: number): RateSource {
  if (changes.length === 0) return configuredRate;
  return (entry) => vatRateAt(entry.source === 'compaction' ? `${entry.date}T23:59:59.999Z` : entry.postedAt, changes, configuredRate);
}

/** Derived per posting, so months add up to their quarter and quarters to the year to the baisa. */
function add(acc: Accumulator, entry: LedgerEntry, rate: RateSource): void {
  acc.count += 1;
  if (entry.kind === 'revenue') {
    if (entry.vat !== 0) {
      acc.taxableSales += entry.amount;
      acc.outputVat += entry.vat;
    } else {
      acc.salesWithoutVat += entry.amount;
    }
    return;
  }
  if (entry.vat !== 0) {
    acc.inputVat += entry.vat;
    if (entry.amount !== 0) {
      acc.ledgerPurchases += entry.amount;
    } else {
      acc.vatOnlyInput += entry.vat;
      const ratePct = typeof rate === 'number' ? rate : rate(entry);
      if (ratePct > 0) acc.derivedPurchases += roundBaisa((entry.vat * 100) / ratePct);
    }
  } else {
    acc.costsWithoutVat += entry.amount;
  }
}

function finish(acc: Accumulator): VatFigures {
  return {
    taxableSales: acc.taxableSales,
    outputVat: acc.outputVat,
    taxablePurchases: acc.ledgerPurchases + acc.derivedPurchases,
    inputVat: acc.inputVat,
    netVat: acc.outputVat - acc.inputVat,
    salesWithoutVat: acc.salesWithoutVat,
    costsWithoutVat: acc.costsWithoutVat,
    vatOnlyInput: acc.vatOnlyInput,
    derivedPurchases: acc.derivedPurchases,
    count: acc.count,
  };
}

/** VAT figures of the postings inside a range (optionally one sector). */
export function vatFigures(entries: readonly LedgerEntry[], range: DateRange, rate: RateSource, sector?: SectorId): VatFigures {
  const acc = blank();
  for (const entry of entries) {
    if (sector && entry.sector !== sector) continue;
    if (entry.date < range.from || entry.date > range.to) continue;
    add(acc, entry, rate);
  }
  return finish(acc);
}

export type VatScope = SectorId | 'group';
export const VAT_SCOPES: readonly VatScope[] = ['group', ...SECTOR_IDS];

export interface VatMonthRow {
  month: string;
  range: DateRange;
  figures: Record<VatScope, VatFigures>;
}

export interface VatQuarterRow {
  quarter: Quarter;
  figures: Record<VatScope, VatFigures>;
  months: VatMonthRow[];
}

export interface VatYear {
  fy: number;
  quarters: VatQuarterRow[];
  total: Record<VatScope, VatFigures>;
}

/**
 * The VAT summary of a fiscal year: four quarters (Oman VAT returns are
 * quarterly), each with its three months, for the group and for every sector.
 * One pass over the ledger.
 */
export function vatYear(entries: readonly LedgerEntry[], fy: number, rate: RateSource): VatYear {
  const quarters = fiscalQuarters(fy);
  const scopes = () => Object.fromEntries(VAT_SCOPES.map((scope) => [scope, blank()])) as Record<VatScope, Accumulator>;
  const byMonth = new Map<string, Record<VatScope, Accumulator>>();
  for (const quarter of quarters) for (const month of quarter.months) byMonth.set(month, scopes());

  for (const entry of entries) {
    const bucket = byMonth.get(entry.date.slice(0, 7));
    if (!bucket) continue;
    add(bucket.group, entry, rate);
    add(bucket[entry.sector], entry, rate);
  }

  const merge = (parts: Accumulator[]): Accumulator => {
    const sum = blank();
    for (const part of parts) for (const key of Object.keys(sum) as (keyof Accumulator)[]) sum[key] += part[key];
    return sum;
  };
  const figuresOf = (pick: (scope: VatScope) => Accumulator) =>
    Object.fromEntries(VAT_SCOPES.map((scope) => [scope, finish(pick(scope))])) as Record<VatScope, VatFigures>;

  const quarterRows = quarters.map((quarter) => ({
    quarter,
    figures: figuresOf((scope) => merge(quarter.months.map((month) => byMonth.get(month)![scope]))),
    months: quarter.months.map((month) => ({
      month,
      range: clipMonth(month, quarter.range),
      figures: figuresOf((scope) => byMonth.get(month)![scope]),
    })),
  }));
  const total = figuresOf((scope) => merge(Array.from(byMonth.values()).map((bucket) => bucket[scope])));
  return { fy, quarters: quarterRows, total };
}

/** Days after the end of a tax period within which the Oman VAT return is due. */
export const VAT_RETURN_DUE_DAYS = 30;

/**
 * Where a VAT quarter stands today: not started, in progress, ended with its
 * return still due, or past its due date. (The portal does not record filings.)
 */
export type QuarterStatus = 'upcoming' | 'open' | 'due' | 'ended';

export function quarterStatus(quarter: Quarter, today: ISODate): { status: QuarterStatus; dueDate: ISODate } {
  const dueDate = addDays(quarter.range.to, VAT_RETURN_DUE_DAYS);
  if (today < quarter.range.from) return { status: 'upcoming', dueDate };
  if (today <= quarter.range.to) return { status: 'open', dueDate };
  return { status: today <= dueDate ? 'due' : 'ended', dueDate };
}
