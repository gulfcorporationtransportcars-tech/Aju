import { describe, expect, it } from 'vitest';
import { profitAndLoss } from '@/core/ledger';
import type { AuditEntry } from '@/core/audit';
import { VAT_SETTINGS_ENTITY, vatRateAt, vatRateChanges } from '@/group/shared/vatHistory';
import { quarterStatus, rateWhenPosted, VAT_SCOPES, vatFigures, vatYear } from '../lib/vat';
import { fiscalQuarters } from '../lib/period';
import { entry, sampleLedger } from './helpers';

const FY = { from: '2026-01-01', to: '2026-12-31' };

/** A tax-settings entry as the settings screen writes it to the audit trail. */
function settingsEntry(at: string, from: number, to: number): AuditEntry {
  return {
    seq: 1,
    at,
    actorId: 'DH-0001',
    actorName_en: 'Owner',
    actorName_ar: 'المالك',
    actorRole: 'super_admin',
    workspace: 'group',
    action: 'settings',
    entity: VAT_SETTINGS_ENTITY,
    entityId: 'VAT',
    summary_en: '',
    summary_ar: '',
    meta: { vatEnabled: true, vatRatePct: to, previousVatRatePct: from },
    prevHash: '',
    hash: '',
  };
}

describe('VAT figures', () => {
  it('separates taxable from untaxed postings and agrees with the profit and loss', () => {
    const ledger = sampleLedger();
    const figures = vatFigures(ledger, FY, 5);
    const pnl = profitAndLoss(ledger, FY);
    expect(figures.outputVat).toBe(pnl.outputVat);
    expect(figures.inputVat).toBe(pnl.inputVat);
    expect(figures.netVat).toBe(pnl.netVatPayable);
    expect(figures.taxableSales + figures.salesWithoutVat).toBe(pnl.revenue);
    expect(figures.salesWithoutVat).toBe(90_000);
    expect(figures.taxablePurchases - figures.derivedPurchases + figures.costsWithoutVat).toBe(pnl.expenses);
  });

  it('works the value of VAT-only stock purchases back from the VAT at the configured rate', () => {
    const ledger = sampleLedger();
    const construction = vatFigures(ledger, FY, 5, 'construction');
    expect(construction.vatOnlyInput).toBe(40_000);
    expect(construction.derivedPurchases).toBe(800_000);
    expect(construction.taxablePurchases).toBe(800_000); // the COGS posting carries no VAT
    expect(construction.inputVat).toBe(40_000);
    // with no rate there is nothing to derive from — the input VAT still counts
    const noRate = vatFigures(ledger, FY, 0, 'construction');
    expect(noRate.derivedPurchases).toBe(0);
    expect(noRate.taxablePurchases).toBe(0);
    expect(noRate.inputVat).toBe(40_000);
  });

  it('keeps earlier periods as they were when the rate changes: each purchase is worked back at the rate of its day', () => {
    // 5% until 1 July, 10% until 1 October, 7.5% since
    const changes = vatRateChanges([
      settingsEntry('2026-10-01T06:00:00.000Z', 10, 7.5),
      settingsEntry('2026-07-01T06:00:00.000Z', 5, 10),
      // switching VAT off and on again is not a rate change
      settingsEntry('2026-08-01T06:00:00.000Z', 10, 10),
    ]);
    expect(changes.map((change) => [change.from, change.to])).toEqual([[5, 10], [10, 7.5]]);
    expect(vatRateAt('2026-03-01T00:00:00.000Z', changes, 7.5)).toBe(5);
    expect(vatRateAt('2026-07-01T06:00:00.000Z', changes, 7.5)).toBe(10);
    expect(vatRateAt('2026-11-20T00:00:00.000Z', changes, 7.5)).toBe(7.5);
    expect(vatRateAt('2026-11-20T00:00:00.000Z', [], 5)).toBe(5);

    const purchase = (date: string, vat: number) =>
      entry({ sector: 'construction', category: 'PURCHASE_VAT', kind: 'direct_cost', amount: 0, vat, date, postedAt: `${date}T08:00:00.000Z` });
    const ledger = [purchase('2026-02-10', 5_000), purchase('2026-08-15', 10_000), purchase('2026-11-02', 7_500)];
    const year = vatYear(ledger, 2026, rateWhenPosted(changes, 7.5));
    // each is 100.000 net at the rate of its day
    expect(year.quarters.map((quarter) => quarter.figures.group.derivedPurchases)).toEqual([100_000, 0, 100_000, 100_000]);
    expect(year.total.group.taxablePurchases).toBe(300_000);
    // one flat rate would have rewritten the first two quarters
    expect(vatYear(ledger, 2026, 7.5).quarters[0]!.figures.group.derivedPurchases).toBe(66_667);
    // a daily summary is read at the end of the day it stands for, not when it was folded
    const summary = entry({ sector: 'restaurant', category: 'STOCK_PURCHASES', kind: 'direct_cost', amount: 0, vat: 5_000, date: '2026-03-03', source: 'compaction', postedAt: '2026-12-01T00:00:00.000Z' });
    expect(vatFigures([summary], FY, rateWhenPosted(changes, 7.5)).derivedPurchases).toBe(100_000);
  });

  it('nets a reversed invoice out of taxable sales and output VAT', () => {
    const february = vatFigures(sampleLedger(), { from: '2026-02-01', to: '2026-02-28' }, 5, 'logistics');
    expect(february.taxableSales).toBe(0);
    expect(february.outputVat).toBe(0);
  });

  it('shows a refundable position as a negative net', () => {
    const figures = vatFigures(
      [
        entry({ sector: 'restaurant', category: 'FOOD_SALES', kind: 'revenue', amount: 10_000, vat: 500 }),
        entry({ sector: 'restaurant', category: 'STOCK_PURCHASES', kind: 'direct_cost', amount: 0, vat: 2_000 }),
      ],
      FY,
      5,
    );
    expect(figures.netVat).toBe(-1_500);
  });
});

describe('VAT year', () => {
  const keys = ['taxableSales', 'outputVat', 'taxablePurchases', 'inputVat', 'netVat', 'salesWithoutVat', 'costsWithoutVat', 'vatOnlyInput', 'derivedPurchases', 'count'] as const;

  it('adds months up to quarters, quarters to the year and sectors to the group, to the baisa', () => {
    // odd amounts, so any rounding difference between a month and its quarter would show
    const ledger = [
      ...sampleLedger(),
      entry({ sector: 'restaurant', category: 'STOCK_PURCHASES', kind: 'direct_cost', amount: 0, vat: 333, date: '2026-04-02' }),
      entry({ sector: 'restaurant', category: 'STOCK_PURCHASES', kind: 'direct_cost', amount: 0, vat: 777, date: '2026-05-19' }),
      entry({ sector: 'construction', category: 'PURCHASE_VAT', kind: 'direct_cost', amount: 0, vat: 1_111, date: '2026-06-30' }),
    ];
    const year = vatYear(ledger, 2026, 7);
    expect(year.quarters).toHaveLength(4);
    for (const scope of VAT_SCOPES) {
      for (const key of keys) {
        for (const quarter of year.quarters) {
          expect(quarter.months.reduce((sum, month) => sum + month.figures[scope][key], 0)).toBe(quarter.figures[scope][key]);
        }
        expect(year.quarters.reduce((sum, quarter) => sum + quarter.figures[scope][key], 0)).toBe(year.total[scope][key]);
      }
    }
    for (const key of keys) {
      expect(year.total.logistics[key] + year.total.construction[key] + year.total.restaurant[key]).toBe(year.total.group[key]);
    }
    // and each scope matches a direct calculation over the same dates
    expect(year.total.group).toEqual(vatFigures(ledger, FY, 7));
    expect(year.quarters[1]!.figures.restaurant).toEqual(vatFigures(ledger, year.quarters[1]!.quarter.range, 7, 'restaurant'));
  });

  it('ignores postings of other fiscal years', () => {
    const year = vatYear(sampleLedger(), 2025, 5);
    expect(year.total.group.taxableSales).toBe(800_000);
    expect(year.total.group.count).toBe(2);
  });
});

describe('quarter status', () => {
  const [q1, , , q4] = fiscalQuarters(2026);

  it('follows the quarter from not started to past its return date', () => {
    expect(quarterStatus(q4!, '2026-09-30').status).toBe('upcoming');
    expect(quarterStatus(q4!, '2026-12-13')).toEqual({ status: 'open', dueDate: '2027-01-30' });
    expect(quarterStatus(q1!, '2026-04-30')).toEqual({ status: 'due', dueDate: '2026-04-30' });
    expect(quarterStatus(q1!, '2026-05-01').status).toBe('ended');
  });
});
