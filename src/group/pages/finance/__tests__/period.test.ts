import { describe, expect, it } from 'vitest';
import {
  clipMonth,
  comparisonCaption,
  comparisonLabel,
  comparisonRange,
  defaultMode,
  fiscalQuarters,
  isPartMonth,
  fiscalYearLabel,
  fiscalYearState,
  isISODate,
  monthsInRange,
  parsePeriod,
  periodLabel,
  periodParams,
  periodTag,
  resolveRange,
  sameDayInYear,
  statementPeriod,
} from '../lib/period';

const TODAY = '2026-12-13';
const YEARS = [2026, 2025];

describe('period selection', () => {
  it('opens the year in progress year to date and a closed year in full', () => {
    expect(defaultMode(2026, TODAY)).toBe('ytd');
    expect(defaultMode(2025, TODAY)).toBe('fy');
    expect(parsePeriod({}, YEARS, TODAY)).toMatchObject({ fy: 2026, mode: 'ytd', month: '2026-12' });
    expect(parsePeriod({ fy: '2025' }, YEARS, TODAY)).toMatchObject({ fy: 2025, mode: 'fy', month: '2025-12' });
  });

  it('falls back on anything a hand-edited link gets wrong', () => {
    expect(parsePeriod({ fy: '1999', period: 'weekly', month: '2026-13' }, YEARS, TODAY)).toMatchObject({ fy: 2026, mode: 'ytd', month: '2026-12' });
    expect(parsePeriod({ period: 'custom' }, YEARS, TODAY, false).mode).toBe('ytd');
    expect(parsePeriod({ period: 'custom', from: '2026-06-30', to: '2026-01-01' }, YEARS, TODAY)).toMatchObject({ from: '2026-01-01', to: '2026-06-30' });
    expect(parsePeriod({ period: 'custom', from: '2026-02-31' }, YEARS, TODAY).from).toBe('2026-01-01');
    expect(isISODate('2026-02-29')).toBe(false);
    expect(isISODate('2028-02-29')).toBe(true);
  });

  it('keeps a month in place when the fiscal year changes', () => {
    expect(parsePeriod({ fy: '2025', period: 'month', month: '2026-03' }, YEARS, TODAY).month).toBe('2025-03');
  });

  it('writes only the parameters its mode needs', () => {
    expect(periodParams(parsePeriod({ period: 'fy' }, YEARS, TODAY))).toEqual({ fy: '2026', period: 'fy' });
    expect(periodParams(parsePeriod({ period: 'month', month: '2026-04' }, YEARS, TODAY))).toEqual({ fy: '2026', period: 'month', month: '2026-04' });
    expect(periodParams(parsePeriod({ period: 'custom', from: '2026-01-01', to: '2026-06-30' }, YEARS, TODAY))).toEqual({
      fy: '2026',
      period: 'custom',
      from: '2026-01-01',
      to: '2026-06-30',
    });
  });
});

describe('ranges', () => {
  const pick = (params: Parameters<typeof parsePeriod>[0]) => {
    const selection = parsePeriod(params, YEARS, TODAY);
    const range = resolveRange(selection, TODAY);
    return { selection, range, compare: comparisonRange(selection, range, TODAY) };
  };

  it('covers the full fiscal year, 1 January to 31 December', () => {
    const { range, compare } = pick({ fy: '2025', period: 'fy' });
    expect(range).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(compare).toEqual({ from: '2024-01-01', to: '2024-12-31' });
  });

  it('compares a fiscal year in progress with the previous year up to the same day, not with all of it', () => {
    const { range, compare } = pick({ period: 'fy' });
    expect(range).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(compare).toEqual({ from: '2025-01-01', to: '2025-12-13' });
    // On its last day the year is complete, and so is the comparison.
    const lastDay = parsePeriod({ period: 'fy' }, YEARS, '2026-12-31');
    expect(comparisonRange(lastDay, resolveRange(lastDay, '2026-12-31'), '2026-12-31')).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  });

  it('knows a fiscal year that has not started, one in progress and one that is over', () => {
    expect(fiscalYearState(2027, TODAY)).toBe('upcoming');
    expect(fiscalYearState(2026, TODAY)).toBe('open');
    expect(fiscalYearState(2026, '2026-12-31')).toBe('open');
    expect(fiscalYearState(2025, TODAY)).toBe('closed');
  });

  it('compares the year to date like for like', () => {
    const { range, compare } = pick({ period: 'ytd' });
    expect(range).toEqual({ from: '2026-01-01', to: '2026-12-13' });
    expect(compare).toEqual({ from: '2025-01-01', to: '2025-12-13' });
    // a closed year stops at the same month and day
    expect(pick({ fy: '2025', period: 'ytd' }).range).toEqual({ from: '2025-01-01', to: '2025-12-13' });
  });

  it('handles 29 February', () => {
    expect(sameDayInYear('2028-02-29', 2027)).toBe('2027-02-28');
    expect(sameDayInYear('2027-02-28', 2028)).toBe('2028-02-28');
    const selection = parsePeriod({ period: 'custom', from: '2028-02-01', to: '2028-02-29' }, [2028, 2027], '2028-03-05');
    const range = resolveRange(selection, '2028-03-05');
    expect(comparisonRange(selection, range, '2028-03-05')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    const back = parsePeriod({ period: 'custom', from: '2027-02-01', to: '2027-02-28' }, [2028, 2027], '2028-03-05');
    expect(comparisonRange(back, resolveRange(back, '2028-03-05'), '2028-03-05').to).toBe('2026-02-28');
  });

  it('takes one month and the same month a year earlier', () => {
    const { range, compare } = pick({ period: 'month', month: '2026-02' });
    expect(range).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(compare).toEqual({ from: '2025-02-01', to: '2025-02-28' });
  });

  it('reads the month in progress to date, against the same days a year earlier', () => {
    const { selection, range, compare } = pick({ period: 'month', month: '2026-12' });
    expect(range).toEqual({ from: '2026-12-01', to: '2026-12-13' });
    expect(compare).toEqual({ from: '2025-12-01', to: '2025-12-13' });
    expect(isPartMonth(selection, range)).toBe(true);
    // The last day of a month completes it.
    const full = parsePeriod({ period: 'month', month: '2026-11' }, YEARS, '2026-11-30');
    expect(resolveRange(full, '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(isPartMonth(full, resolveRange(full, '2026-11-30'))).toBe(false);
    // A month that is over, or has not started yet, is shown whole.
    expect(pick({ fy: '2026', period: 'month', month: '2026-11' }).range.to).toBe('2026-11-30');
    const ahead = parsePeriod({ period: 'month', month: '2026-09' }, YEARS, '2026-06-10');
    expect(resolveRange(ahead, '2026-06-10')).toEqual({ from: '2026-09-01', to: '2026-09-30' });
  });

  it('shifts a custom range back twelve months', () => {
    const { range, compare } = pick({ period: 'custom', from: '2026-03-15', to: '2026-09-14' });
    expect(range).toEqual({ from: '2026-03-15', to: '2026-09-14' });
    expect(compare).toEqual({ from: '2025-03-15', to: '2025-09-14' });
  });

  it('lists and clips the months of a range', () => {
    const range = { from: '2026-11-20', to: '2027-01-10' };
    expect(monthsInRange(range)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(clipMonth('2026-11', range)).toEqual({ from: '2026-11-20', to: '2026-11-30' });
    expect(clipMonth('2026-12', range)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(clipMonth('2027-01', range)).toEqual({ from: '2027-01-01', to: '2027-01-10' });
  });

  it('splits the fiscal year into four VAT quarters', () => {
    const quarters = fiscalQuarters(2026);
    expect(quarters.map((quarter) => quarter.range)).toEqual([
      { from: '2026-01-01', to: '2026-03-31' },
      { from: '2026-04-01', to: '2026-06-30' },
      { from: '2026-07-01', to: '2026-09-30' },
      { from: '2026-10-01', to: '2026-12-31' },
    ]);
    expect(quarters[3]!.months).toEqual(['2026-10', '2026-11', '2026-12']);
  });
});

describe('labels', () => {
  it('names the fiscal year with its dates in both languages', () => {
    expect(fiscalYearLabel(2026, 'en')).toBe('FY 2026 (1 Jan – 31 Dec)');
    expect(fiscalYearLabel(2026, 'ar')).toBe('السنة المالية 2026 (1 يناير – 31 ديسمبر)');
  });

  it('describes the period and what it is compared with', () => {
    const selection = parsePeriod({ period: 'ytd' }, YEARS, TODAY);
    const range = resolveRange(selection, TODAY);
    expect(periodLabel(selection, range, 'en')).toBe('1 Jan 2026 – 13 Dec 2026');
    const compare = comparisonRange(selection, range, TODAY);
    expect(comparisonLabel(selection, compare, 'en')).toBe('the same period of FY 2025');
    expect(comparisonCaption(selection, compare, 'en')).toBe('the same period of FY 2025 (1 Jan 2025 – 13 Dec 2025)');
    const full = parsePeriod({ fy: '2025', period: 'fy' }, YEARS, TODAY);
    expect(periodLabel(full, resolveRange(full, TODAY), 'ar')).toBe('السنة المالية 2025');
    expect(comparisonLabel(full, comparisonRange(full, resolveRange(full, TODAY), TODAY), 'en')).toBe('FY 2024');
    const open = parsePeriod({ period: 'fy' }, YEARS, TODAY);
    expect(comparisonLabel(open, comparisonRange(open, resolveRange(open, TODAY), TODAY), 'en')).toBe('FY 2025 to the same date');
  });

  it('says when a month is shown to date, and against which days', () => {
    const selection = parsePeriod({ period: 'month', month: '2026-12' }, YEARS, TODAY);
    const range = resolveRange(selection, TODAY);
    const compare = comparisonRange(selection, range, TODAY);
    expect(periodLabel(selection, range, 'en')).toBe('December 2026 to date');
    expect(periodLabel(selection, range, 'ar')).toBe('ديسمبر 2026 حتى تاريخه');
    expect(comparisonLabel(selection, compare, 'en')).toBe('the same days of December 2025');
    expect(comparisonCaption(selection, compare, 'en')).toBe('the same days of December 2025 (1 Dec 2025 – 13 Dec 2025)');
    const november = parsePeriod({ period: 'month', month: '2026-11' }, YEARS, TODAY);
    expect(periodLabel(november, resolveRange(november, TODAY), 'en')).toBe('November 2026');
  });

  it('names a custom comparison by its dates once', () => {
    const selection = parsePeriod({ period: 'custom', from: '2026-04-01', to: '2026-06-30' }, YEARS, TODAY);
    const compare = comparisonRange(selection, resolveRange(selection, TODAY), TODAY);
    expect(comparisonCaption(selection, compare, 'en')).toBe('1 Apr 2025 – 30 Jun 2025');
  });

  it('words the printed statement period for a closed and an open year', () => {
    const closed = parsePeriod({ fy: '2025', period: 'fy' }, YEARS, TODAY);
    expect(statementPeriod(closed, resolveRange(closed, TODAY), TODAY).en).toBe('For the fiscal year ended 31 December 2025');
    const open = parsePeriod({ period: 'fy' }, YEARS, TODAY);
    const text = statementPeriod(open, resolveRange(open, TODAY), TODAY);
    expect(text.en).toBe('For the fiscal year ending 31 December 2026 (figures to 13 December 2026)');
    expect(text.ar).toContain('31 ديسمبر 2026');
    const month = parsePeriod({ period: 'month', month: '2026-11' }, YEARS, TODAY);
    expect(statementPeriod(month, resolveRange(month, TODAY), TODAY).en).toBe('For the month ended 30 November 2026');
    // The month in progress names the day its figures run to, never a future month end.
    const current = parsePeriod({ period: 'month', month: '2026-12' }, YEARS, TODAY);
    const text2 = statementPeriod(current, resolveRange(current, TODAY), TODAY);
    expect(text2.en).toBe('For the period from 1 December 2026 to 13 December 2026');
    expect(text2.ar).toContain('13 ديسمبر 2026');
  });

  it('tags documents and file names by period', () => {
    const tag = (params: Parameters<typeof parsePeriod>[0]) => {
      const selection = parsePeriod(params, YEARS, TODAY);
      return periodTag(selection, resolveRange(selection, TODAY));
    };
    expect(tag({ period: 'fy' })).toBe('FY2026');
    expect(tag({ period: 'ytd' })).toBe('FY2026-YTD-1213');
    expect(tag({ period: 'month', month: '2026-07' })).toBe('2026-07');
    expect(tag({ period: 'month', month: '2026-12' })).toBe('2026-12-MTD-13');
    expect(tag({ period: 'custom', from: '2026-01-01', to: '2026-06-30' })).toBe('20260101-20260630');
  });
});
