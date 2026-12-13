import { beforeAll, describe, expect, it } from 'vitest';
import { profitAndLoss } from '@/core/ledger';
import { SECTOR_IDS } from '@/core/sectors';
import { buildPnlMatrix, categoryLabel, distinctCategoryLabels, entriesInRange, expenseStructure, groupPnl, linesOfKind, monthlyTrend, pctChange, ratioOrNull } from '../lib/pnl';
import { buildStatement, rowChange, statementLayout } from '../lib/statement';
import { entry, registerTestCategories, sampleLedger } from './helpers';

const Q1 = { from: '2026-01-01', to: '2026-03-31' };
const Q1_2025 = { from: '2025-01-01', to: '2025-03-31' };

beforeAll(registerTestCategories);

describe('group profit and loss', () => {
  it('adds the three sectors up to the group, to the baisa', () => {
    const ledger = sampleLedger();
    const result = groupPnl(entriesInRange(ledger, Q1));
    const sum = (pick: (pnl: (typeof result.sectors)[number]['pnl']) => number) => result.sectors.reduce((total, row) => total + pick(row.pnl), 0);
    expect(result.sectors.map((row) => row.sector)).toEqual([...SECTOR_IDS]);
    expect(sum((pnl) => pnl.revenue)).toBe(result.group.revenue);
    expect(sum((pnl) => pnl.expenses)).toBe(result.group.expenses);
    expect(sum((pnl) => pnl.netProfit)).toBe(result.group.netProfit);
    // and agrees with the core ledger report every sector dashboard uses
    expect(result.group).toEqual(profitAndLoss(ledger, Q1));
    expect(result.group.revenue).toBe(1_000_000 + 2_400_000 + 600_000 + 90_000);
    expect(result.group.netProfit).toBe(result.group.revenue - result.group.directCost - result.group.overhead);
  });

  it('gives each sector its share of group revenue, and none when there is no revenue', () => {
    const result = groupPnl(entriesInRange(sampleLedger(), Q1));
    const shares = result.sectors.map((row) => row.revenueSharePct ?? 0);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    expect(groupPnl([]).sectors.every((row) => row.revenueSharePct === null)).toBe(true);
  });

  it('nets a reversed invoice to nothing', () => {
    const ledger = sampleLedger();
    const february = groupPnl(entriesInRange(ledger, { from: '2026-02-01', to: '2026-02-28' }));
    expect(february.sectors[0]!.pnl.revenue).toBe(0);
    expect(february.sectors[0]!.pnl.outputVat).toBe(0);
  });

  it('measures change against the previous period and refuses to divide by nothing', () => {
    expect(pctChange(120, 100)).toBeCloseTo(20);
    expect(pctChange(-50, 100)).toBeCloseTo(-150);
    expect(pctChange(50, -100)).toBeCloseTo(150);
    expect(pctChange(10, 0)).toBeNull();
    expect(ratioOrNull(5, 0)).toBeNull();
    expect(ratioOrNull(25, 100)).toBe(25);
  });
});

describe('statement matrix', () => {
  it('merges a category code shared by several sectors on one line', () => {
    const matrix = buildPnlMatrix(sampleLedger(), [
      { id: 'logistics', sector: 'logistics', range: Q1 },
      { id: 'construction', sector: 'construction', range: Q1 },
      { id: 'restaurant', sector: 'restaurant', range: Q1 },
      { id: 'total', range: Q1 },
    ]);
    const salaries = matrix.lines.find((line) => line.key === 'overhead:SALARIES')!;
    expect(salaries.values).toEqual([250_000, 400_000, 0, 650_000]);
    expect(salaries.sectors.sort()).toEqual(['construction', 'logistics']);
    expect(categoryLabel('SALARIES', 'en', salaries.sectors)).toBe('Salaries and wages'); // the first sector's wording
    expect(categoryLabel('RENT', 'ar')).toBe('الإيجار');
    expect(categoryLabel('NOT_REGISTERED', 'ar')).toBe('Not registered');
  });

  it('tells apart two categories that different sectors word the same way', () => {
    const statement = buildStatement(sampleLedger(), statementLayout({ range: Q1 }));
    const label = (id: string) => statement.rows.find((row) => row.id === id)!.label;
    // Arabic: both costs of sales read "تكلفة المواد المباعة", so each names its sector
    expect(label('direct_cost:MATERIAL_COGS').ar).toBe('تكلفة المواد المباعة (مواد البناء والمقاولات)');
    expect(label('direct_cost:FOOD_COST').ar).toBe('تكلفة المواد المباعة (المطاعم والمقاهي)');
    // English wordings differ, so they stay as registered
    expect(label('direct_cost:MATERIAL_COGS').en).toBe('Cost of materials sold');
    expect(label('direct_cost:FOOD_COST').en).toBe('Food cost (COGS)');
    // a code shared by sectors is one line and needs no suffix
    expect(label('overhead:SALARIES').ar).toBe('الرواتب والأجور');
    // one sector on its own has nothing to confuse
    const cafes = buildStatement(sampleLedger(), statementLayout({ sector: 'restaurant', range: Q1 }));
    expect(cafes.rows.find((row) => row.id === 'direct_cost:FOOD_COST')!.label.ar).toBe('تكلفة المواد المباعة');
    expect(distinctCategoryLabels([{ key: 'a', code: 'FUEL', sectors: ['logistics'] }], 'ar').get('a')).toBe('الوقود');
  });

  it('leaves VAT-only lines out of the statement and sorts by the total column', () => {
    const matrix = buildPnlMatrix(sampleLedger(), [{ id: 'total', range: Q1 }]);
    const direct = linesOfKind(matrix, 'direct_cost', 0);
    expect(direct.map((line) => line.code)).toEqual(['MATERIAL_COGS', 'FUEL', 'FOOD_COST']);
    expect(direct.some((line) => line.code === 'PURCHASE_VAT')).toBe(false);
  });

  it('computes totals, profits and margins per column', () => {
    const ledger = sampleLedger();
    const matrix = buildPnlMatrix(ledger, [
      { id: 'logistics', sector: 'logistics', range: Q1 },
      { id: 'empty', sector: 'restaurant', range: { from: '2024-01-01', to: '2024-12-31' } },
    ]);
    const logistics = profitAndLoss(ledger, { sector: 'logistics', ...Q1 });
    expect(matrix.totals.revenue[0]).toBe(logistics.revenue);
    expect(matrix.grossProfit[0]).toBe(logistics.grossProfit);
    expect(matrix.netProfit[0]).toBe(logistics.netProfit);
    expect(matrix.netMarginPct[0]).toBeCloseTo(logistics.netMarginPct);
    expect(matrix.netMarginPct[1]).toBeNull();
    expect(matrix.grossProfit[1]).toBe(0);
  });
});

describe('statement of profit or loss', () => {
  it('lays the consolidated statement out by sector with a group total', () => {
    const ledger = sampleLedger();
    const statement = buildStatement(ledger, statementLayout({ range: Q1, compare: Q1_2025 }));
    expect(statement.layout.columns.map((column) => column.id)).toEqual(['logistics', 'construction', 'restaurant']);
    expect(statement.rows.map((row) => row.id)).toEqual([
      'section:revenue',
      'revenue:MATERIAL_SALES',
      'revenue:FREIGHT',
      'revenue:FOOD_SALES',
      'total:revenue',
      'section:direct_cost',
      'direct_cost:MATERIAL_COGS',
      'direct_cost:FUEL',
      'direct_cost:FOOD_COST',
      'total:direct_cost',
      'gross',
      'gross-margin',
      'section:overhead',
      'overhead:SALARIES',
      'overhead:RENT',
      'total:overhead',
      'net',
      'net-margin',
    ]);
    for (const row of statement.rows) {
      if (row.type === 'section' || row.type === 'margin') continue;
      expect(row.values.reduce<number>((sum, value) => sum + (value ?? 0), 0)).toBe(row.total);
    }
    const group = profitAndLoss(ledger, Q1);
    const byId = Object.fromEntries(statement.rows.map((row) => [row.id, row]));
    expect(byId['total:revenue']!.total).toBe(group.revenue);
    expect(byId.gross!.total).toBe(group.grossProfit);
    expect(byId.net!.total).toBe(group.netProfit);
    expect(byId['net-margin']!.total).toBeCloseTo(group.netMarginPct);
    // comparison with the same period of the previous fiscal year
    const before = profitAndLoss(ledger, Q1_2025);
    expect(byId.net!.previous).toBe(before.netProfit);
    expect(rowChange(byId['total:revenue']!)).toEqual({ amount: group.revenue - before.revenue, pct: pctChange(group.revenue, before.revenue) });
    expect(rowChange(byId['net-margin']!).pct).toBeNull();
    expect(rowChange(byId['net-margin']!).amount).toBeCloseTo(group.netMarginPct - before.netMarginPct);
    expect(byId['total:direct_cost']!.goodWhen).toBe('down');
    expect(byId['total:revenue']!.goodWhen).toBe('up');
  });

  it('lays one sector out month by month, each month clipped to the period', () => {
    const ledger = sampleLedger();
    const layout = statementLayout({ sector: 'logistics', range: { from: '2026-01-10', to: '2026-03-20' } });
    expect(layout.columns.map((column) => [column.id, column.range.from, column.range.to])).toEqual([
      ['2026-01', '2026-01-10', '2026-01-31'],
      ['2026-02', '2026-02-01', '2026-02-28'],
      ['2026-03', '2026-03-01', '2026-03-20'],
    ]);
    expect(layout.previous).toBeUndefined();
    const statement = buildStatement(ledger, layout);
    const revenue = statement.rows.find((row) => row.id === 'total:revenue')!;
    expect(revenue.values).toEqual([1_000_000, 0, 0]);
    expect(revenue.total).toBe(1_000_000);
    expect(revenue.previous).toBeNull();
  });

  it('shows only the total for a single month or a range longer than a year', () => {
    expect(statementLayout({ sector: 'restaurant', range: { from: '2026-03-01', to: '2026-03-31' } }).columns).toEqual([]);
    const long = statementLayout({ sector: 'restaurant', range: { from: '2025-01-01', to: '2026-03-31' } });
    expect(long.columns).toEqual([]);
    expect(long.monthCount).toBe(15);
  });

  it('reports an empty period', () => {
    const statement = buildStatement(sampleLedger(), statementLayout({ range: { from: '2024-01-01', to: '2024-12-31' } }));
    expect(statement.hasPostings).toBe(false);
    expect(statement.rows.find((row) => row.id === 'net')!.total).toBe(0);
    expect(statement.rows.find((row) => row.id === 'net-margin')!.total).toBeNull();
  });
});

describe('trend and expense structure', () => {
  it('buckets revenue and expenses by month and sector', () => {
    const trend = monthlyTrend(sampleLedger(), ['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(trend[0]).toMatchObject({ month: '2026-01', revenue: 1_000_000, expenses: 550_000, netProfit: 450_000, hasData: true });
    expect(trend[1]!.revenueBySector).toEqual({ logistics: 0, construction: 2_400_000, restaurant: 0 });
    expect(trend[3]).toMatchObject({ hasData: false, revenue: 0, netProfit: 0 });
  });

  it('ranks expense categories across the group and for one sector', () => {
    const slice = entriesInRange(sampleLedger(), Q1);
    const all = expenseStructure(slice);
    expect(all.map((line) => line.code)).toEqual(['MATERIAL_COGS', 'SALARIES', 'FUEL', 'FOOD_COST', 'RENT']);
    expect(all[1]!.bySector).toEqual({ logistics: 250_000, construction: 400_000, restaurant: 0 });
    expect(all.reduce((sum, line) => sum + line.total, 0)).toBe(profitAndLoss(slice).expenses);
    expect(expenseStructure(slice, 'restaurant').map((line) => line.code)).toEqual(['FOOD_COST', 'RENT']);
    // a stock gain (negative cost) is not an expense to rank
    expect(expenseStructure([entry({ sector: 'restaurant', category: 'STOCK_VARIANCE', kind: 'direct_cost', amount: -500 })])).toEqual([]);
  });
});
