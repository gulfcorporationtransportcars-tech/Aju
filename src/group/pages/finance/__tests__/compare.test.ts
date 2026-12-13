import { beforeAll, describe, expect, it } from 'vitest';
import type { LedgerEntry } from '@/core/ledger';
import { apportionNote, comparisonLedgerRange, comparisonSlice, comparisonStatus, isMonthSummary, ledgerCoverageStart } from '../lib/compare';
import { comparisonRange, parsePeriod, resolveRange } from '../lib/period';
import { groupPnl, entriesInRange } from '../lib/pnl';
import { buildStatement, statementLayout } from '../lib/statement';
import { entry, registerTestCategories } from './helpers';

const TODAY = '2026-12-13';
const YEARS = [2026, 2025];

const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * The shape of the seeded ledger: every month from January 2025 to November
 * 2026 held as month-end summaries (revenue 31,000 and costs 24,800 a month,
 * so a day is worth exactly 1,000 and 800 in a 31-day month), and December 2026
 * — the month in progress — held posting by posting up to the 13th.
 */
function seededLedger(): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  for (let index = 0; index < 23; index += 1) {
    const year = 2025 + Math.floor(index / 12);
    const month = `${year}-${String((index % 12) + 1).padStart(2, '0')}`;
    const date = monthEnd(month);
    const days = Number(date.slice(8, 10));
    entries.push(
      entry({ sector: 'logistics', category: 'FREIGHT', kind: 'revenue', amount: days * 1_000_000, vat: days * 50_000, date, refType: 'monthly_summary', source: 'baseline' }),
      entry({ sector: 'logistics', category: 'FUEL', kind: 'direct_cost', amount: days * 800_000, vat: days * 40_000, date, refType: 'monthly_summary', source: 'baseline' }),
    );
  }
  for (let day = 1; day <= 13; day += 1) {
    const date = `2026-12-${String(day).padStart(2, '0')}`;
    entries.push(entry({ sector: 'logistics', category: 'FREIGHT', kind: 'revenue', amount: 1_200_000, vat: 60_000, date, refType: 'freight_invoice', ref: `FINV-2026-${day}` }));
  }
  return entries;
}

const pick = (params: Parameters<typeof parsePeriod>[0], today = TODAY) => {
  const selection = parsePeriod(params, YEARS, today);
  const range = resolveRange(selection, today);
  return { selection, range, compare: comparisonRange(selection, range, today) };
};

beforeAll(registerTestCategories);

describe('like-for-like comparison with month-end summaries', () => {
  const ledger = seededLedger();
  const revenue = (entries: readonly LedgerEntry[]) => groupPnl(entries).group.revenue;

  it('recognises a month-end summary', () => {
    expect(isMonthSummary({ refType: 'monthly_summary', date: '2025-12-31' })).toBe(true);
    expect(isMonthSummary({ refType: 'monthly_summary', date: '2025-12-13' })).toBe(false);
    expect(isMonthSummary({ refType: 'freight_invoice', date: '2025-12-31' })).toBe(false);
  });

  it('year to date: takes 13 of the 31 days of December 2025, so eleven months and 13 days meet eleven months and 13 days', () => {
    const { range, compare } = pick({ period: 'ytd' });
    const slice = comparisonSlice(ledger, compare);
    // The old reading left December 2025 out altogether (its summary is dated the 31st).
    const naive = revenue(entriesInRange(ledger, compare));
    const januaryToNovember = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30].reduce((sum, days) => sum + days * 1_000_000, 0);
    expect(naive).toBe(januaryToNovember);
    expect(revenue(slice.entries)).toBe(januaryToNovember + 13_000_000);
    expect(slice.apportioned).toEqual([{ month: '2025-12', days: 13, daysInMonth: 31, sectors: ['logistics'] }]);
    // Apportioned VAT follows the amount, and the copy is dated inside the period.
    const december = slice.entries.filter((item) => item.date.startsWith('2025-12'));
    expect(december.map((item) => [item.date, item.amount, item.vat])).toEqual([
      ['2025-12-13', 13_000_000, 650_000],
      ['2025-12-13', 10_400_000, 520_000],
    ]);
    // The current period is read exactly as posted.
    expect(revenue(entriesInRange(ledger, range))).toBe(
      [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30].reduce((sum, days) => sum + days * 1_000_000, 0) + 13 * 1_200_000,
    );
    // The ledger is never changed.
    expect(ledger.find((item) => item.date === '2025-12-31')!.amount).toBe(31_000_000);
  });

  it('the month in progress: 1–13 December 2026 against 13/31 of December 2025', () => {
    const { range, compare } = pick({ period: 'month', month: '2026-12' });
    expect(range).toEqual({ from: '2026-12-01', to: '2026-12-13' });
    const slice = comparisonSlice(ledger, compare);
    expect(revenue(slice.entries)).toBe(13_000_000);
    expect(groupPnl(slice.entries).group.netProfit).toBe(13 * 200_000);
  });

  it('a fiscal year in progress is compared up to the same day', () => {
    const { compare } = pick({ period: 'fy' });
    expect(revenue(comparisonSlice(ledger, compare).entries)).toBe(revenue(comparisonSlice(ledger, pick({ period: 'ytd' }).compare).entries));
  });

  it('leaves alone a month held as a summary in both years: both sides read the ledger the same way', () => {
    // 15 April – 15 June 2026: April and June 2026 are summaries too, so April 2025 counts whole (its summary is
    // dated inside the period, like April 2026's) and June 2025 not at all (dated after it, like June 2026's).
    const { range, compare } = pick({ period: 'custom', from: '2026-04-15', to: '2026-06-15' });
    const slice = comparisonSlice(ledger, compare);
    expect(slice.apportioned).toEqual([]);
    expect(revenue(slice.entries)).toBe(revenue(entriesInRange(ledger, compare)));
    expect(revenue(entriesInRange(ledger, range))).toBe(revenue(slice.entries));
  });

  it('apportions both ends of a custom period that meets detail in the current year', () => {
    // 5–13 December 2026 against 5–13 December 2025: 9 of 31 days.
    const slice = comparisonSlice(ledger, pick({ period: 'custom', from: '2026-12-05', to: '2026-12-13' }).compare);
    expect(revenue(slice.entries)).toBe(9_000_000);
    expect(slice.apportioned).toEqual([{ month: '2025-12', days: 9, daysInMonth: 31, sectors: ['logistics'] }]);
  });

  it('sends the ledger link of an apportioned figure to the whole month, so its summary is listed', () => {
    const { compare } = pick({ period: 'ytd' });
    const slice = comparisonSlice(ledger, compare);
    expect(comparisonLedgerRange(compare, slice.apportioned)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(comparisonLedgerRange(compare, [])).toEqual(compare);
  });

  it('explains an apportioned month in both languages', () => {
    const note = apportionNote({ month: '2025-12', days: 13, daysInMonth: 31, sectors: ['logistics'] });
    expect(note.en).toBe('December 2025 is held in the ledger as one month-end summary, so the comparison takes 13 of its 31 days, pro rata.');
    expect(note.ar).toContain('ديسمبر 2025');
    expect(note.ar).toContain('13 يوماً من أصل 31 يوماً');
  });

  it('feeds the statement comparison column, the current columns unchanged', () => {
    const { range, compare } = pick({ period: 'ytd' });
    const layout = statementLayout({ range, compare });
    const slice = comparisonSlice(ledger, compare);
    const statement = buildStatement(ledger, layout, slice.entries);
    const total = statement.rows.find((row) => row.id === 'total:revenue')!;
    expect(total.previous).toBe(revenue(slice.entries));
    expect(total.total).toBe(revenue(entriesInRange(ledger, range)));
    const gross = statement.rows.find((row) => row.id === 'gross')!;
    expect(gross.previous).toBe(groupPnl(slice.entries).group.grossProfit);
    // Without a slice the column reads the ledger as it is.
    expect(buildStatement(ledger, layout).rows.find((row) => row.id === 'total:revenue')!.previous).toBe(revenue(entriesInRange(ledger, compare)));
  });
});

describe('a comparison the ledger cannot cover in full', () => {
  const ledger = seededLedger();

  it('starts the ledger on the first day of its first summarised month', () => {
    expect(ledgerCoverageStart(ledger)).toBe('2025-01-01');
    expect(ledgerCoverageStart([])).toBeNull();
    expect(ledgerCoverageStart([entry({ sector: 'logistics', category: 'FREIGHT', kind: 'revenue', date: '2026-03-04' })])).toBe('2026-03-04');
  });

  it('is partial when it starts before the ledger, absent when nothing was posted in it', () => {
    const start = ledgerCoverageStart(ledger);
    const cross = pick({ period: 'custom', from: '2025-07-01', to: '2026-06-30' }).compare;
    expect(cross).toEqual({ from: '2024-07-01', to: '2025-06-30' });
    expect(comparisonStatus(comparisonSlice(ledger, cross), cross, start)).toBe('partial');
    const before = pick({ fy: '2025', period: 'fy' }).compare;
    expect(comparisonStatus(comparisonSlice(ledger, before), before, start)).toBe('none');
    const ytd = pick({ period: 'ytd' }).compare;
    expect(comparisonStatus(comparisonSlice(ledger, ytd), ytd, start)).toBe('complete');
  });
});
