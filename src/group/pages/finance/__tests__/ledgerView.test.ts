import { beforeAll, describe, expect, it } from 'vitest';
import { profitAndLoss } from '@/core/ledger';
import { normalizeSearchText } from '@/core/ui';
import {
  applyLedgerFilters,
  buildReversalIndex,
  categoryOptions,
  dimensionInfo,
  isKindFilter,
  isLedgerSource,
  isSectorId,
  ledgerSearchText,
  ledgerTotals,
  parseLedgerFilters,
  posterId,
  refTypeLabel,
  writeLedgerFilters,
  type LedgerFilters,
} from '../lib/ledgerView';
import { ledgerQuery, withQuery } from '../lib/links';
import { entry, registerTestCategories, sampleLedger } from './helpers';

const NONE: LedgerFilters = { sector: '', kind: '', category: '', source: '', from: '', to: '', ref: '' };

beforeAll(registerTestCategories);

describe('ledger filters', () => {
  const ledger = sampleLedger();

  it('returns everything without filters', () => {
    expect(applyLedgerFilters(ledger, NONE)).toHaveLength(ledger.length);
  });

  it('filters by sector, kind, category, source and dates', () => {
    expect(applyLedgerFilters(ledger, { ...NONE, sector: 'restaurant' }).every((entry) => entry.sector === 'restaurant')).toBe(true);
    expect(applyLedgerFilters(ledger, { ...NONE, kind: 'revenue' }).every((entry) => entry.kind === 'revenue')).toBe(true);
    const costs = applyLedgerFilters(ledger, { ...NONE, kind: 'cost' });
    expect(costs.length).toBeGreaterThan(0);
    expect(costs.every((entry) => entry.kind !== 'revenue')).toBe(true);
    // Revenue and direct costs: what a gross-profit figure of the statement is made of.
    const gross = applyLedgerFilters(ledger, { ...NONE, kind: 'gross', sector: 'construction' });
    expect(gross.map((entry) => entry.kind).sort()).toEqual(['direct_cost', 'direct_cost', 'revenue']);
    const pnl = profitAndLoss(ledger, { sector: 'construction' });
    expect(ledgerTotals(gross).net).toBe(pnl.grossProfit);
    expect(ledgerTotals(applyLedgerFilters(ledger, { ...NONE, sector: 'construction' })).net).toBe(pnl.netProfit);
    expect(applyLedgerFilters(ledger, { ...NONE, category: 'SALARIES' }).map((entry) => entry.sector)).toEqual(['logistics', 'construction']);
    expect(applyLedgerFilters(ledger, { ...NONE, category: 'SALARIES', sector: 'construction' })).toHaveLength(1);
    expect(applyLedgerFilters(ledger, { ...NONE, source: 'baseline' })).toHaveLength(3);
    const february = applyLedgerFilters(ledger, { ...NONE, from: '2026-02-01', to: '2026-02-28' });
    expect(february.every((entry) => entry.date >= '2026-02-01' && entry.date <= '2026-02-28')).toBe(true);
    expect(applyLedgerFilters(ledger, { ...NONE, from: '2026-03-01' }).every((entry) => entry.date >= '2026-03-01')).toBe(true);
  });

  it('searches the reference, the dimension and the memo in either language', () => {
    expect(applyLedgerFilters(ledger, { ...NONE, ref: 'finv-2026-00002' })).toHaveLength(2);
    expect(applyLedgerFilters(ledger, { ...NONE, ref: '4521' })).toHaveLength(1);
    expect(applyLedgerFilters(ledger, { ...NONE, ref: 'ديزل' })).toHaveLength(1);
    expect(applyLedgerFilters(ledger, { ...NONE, ref: 'prj-2026-004' })).toHaveLength(1);
    expect(applyLedgerFilters(ledger, { ...NONE, ref: 'no such document' })).toHaveLength(0);
    // a caller may pass pre-folded text (the page caches it per posting)
    const calls: string[] = [];
    applyLedgerFilters(ledger, { ...NONE, ref: 'RC-2026', sector: 'restaurant' }, (entry) => {
      calls.push(entry.id);
      return normalizeSearchText(ledgerSearchText(entry));
    });
    expect(calls).toHaveLength(ledger.filter((entry) => entry.sector === 'restaurant').length); // text is only read for rows the cheap filters kept
  });

  it('totals the filtered postings', () => {
    const totals = ledgerTotals(applyLedgerFilters(ledger, { ...NONE, sector: 'logistics', from: '2026-01-01', to: '2026-12-31' }));
    expect(totals).toEqual({ count: 5, revenue: 1_000_000, costs: 550_000, net: 450_000, outputVat: 50_000, inputVat: 15_000 });
    expect(ledgerTotals([])).toEqual({ count: 0, revenue: 0, costs: 0, net: 0, outputVat: 0, inputVat: 0 });
  });

  it('validates values that come from the address bar', () => {
    expect(isSectorId('construction')).toBe(true);
    expect(isSectorId('group')).toBe(false);
    expect(isKindFilter('cost')).toBe(true);
    expect(isKindFilter('gross')).toBe(true);
    expect(isKindFilter('direct_cost')).toBe(true);
    expect(isKindFilter('profit')).toBe(false);
    expect(isLedgerSource('live')).toBe(true);
    expect(isLedgerSource(null)).toBe(false);
  });
});

describe('ledger filters in the address bar', () => {
  const MONTH = { from: '2026-12-01', to: '2026-12-31' };
  const parse = (query: string) => parseLedgerFilters(new URLSearchParams(query), MONTH);

  it('opens on the current month when the link names no dates', () => {
    expect(parse('')).toEqual({ ...NONE, ...MONTH });
    expect(parse('sector=logistics&kind=cost')).toEqual({ ...NONE, ...MONTH, sector: 'logistics', kind: 'cost' });
  });

  it('looks a document up across every date', () => {
    expect(parse('ref=FINV-2026-00002')).toEqual({ ...NONE, ref: 'FINV-2026-00002' });
    expect(parse('ref=FINV-2026-00002&from=2026-02-01')).toEqual({ ...NONE, ref: 'FINV-2026-00002', from: '2026-02-01' });
  });

  it('honours sector, category, kind, source and dates from a report link', () => {
    expect(parse('sector=construction&category=MATERIAL_SALES&kind=revenue&source=seed&from=2026-01-01&to=2026-03-31')).toEqual({
      sector: 'construction',
      kind: 'revenue',
      category: 'MATERIAL_SALES',
      source: 'seed',
      from: '2026-01-01',
      to: '2026-03-31',
      ref: '',
    });
  });

  it('treats an empty bound as "no bound" and drops values it does not know', () => {
    expect(parse('from=&to=')).toEqual(NONE);
    expect(parse('from=2026-02-30&to=2026-06-30')).toMatchObject({ from: '', to: '2026-06-30' });
    expect(parse('sector=group&kind=profit&source=imported')).toMatchObject({ sector: '', kind: '', source: '' });
  });

  it('round-trips through the query string', () => {
    const filters: LedgerFilters = { sector: 'restaurant', kind: 'cost', category: 'FOOD_COST', source: 'compaction', from: '', to: '2026-06-30', ref: 'RC 2026' };
    const params = new URLSearchParams('fy=2026&sector=logistics');
    writeLedgerFilters(params, filters);
    expect(params.get('fy')).toBe('2026'); // parameters of other screens are left alone
    expect(params.has('from')).toBe(true);
    expect(parseLedgerFilters(params, MONTH)).toEqual(filters);
    writeLedgerFilters(params, { ...NONE, ...MONTH });
    expect(params.toString()).toBe('fy=2026&from=2026-12-01&to=2026-12-31');
  });
});

describe('ledger wording', () => {
  const ledger = sampleLedger();

  it('offers the categories of the chosen sector and kind, merged by code across sectors', () => {
    const all = categoryOptions(ledger, 'en', { sector: '', kind: '' });
    expect(all.filter((option) => option.code === 'SALARIES')).toHaveLength(1);
    expect(all[0]!.kind).toBe('revenue');
    const restaurantCosts = categoryOptions(ledger, 'en', { sector: 'restaurant', kind: 'cost' });
    expect(restaurantCosts.map((option) => option.code)).toEqual(['FOOD_COST', 'RENT']);
    expect(categoryOptions(ledger, 'ar', { sector: 'logistics', kind: 'revenue' }).map((option) => option.label)).toEqual(['إيرادات الشحن']);
  });

  it('names document types, with a readable fallback for an unknown one', () => {
    expect(refTypeLabel('freight_invoice', 'en')).toBe('Freight tax invoice');
    expect(refTypeLabel('pos_receipt', 'ar')).toBe('إيصال نقطة البيع');
    expect(refTypeLabel('customs_declaration', 'en')).toBe('Customs declaration');
    expect(refTypeLabel(undefined, 'en')).toBe('');
  });

  it('recognises what a dimension refers to', () => {
    expect(dimensionInfo({ dimension: 'BR1-MAWALEH', sector: 'restaurant' }, 'en')).toMatchObject({ kind: 'branch', code: 'BR1-MAWALEH' });
    expect(dimensionInfo({ dimension: 'BR1-MAWALEH', sector: 'restaurant' }, 'ar')!.name).toContain('مسقط');
    expect(dimensionInfo({ dimension: 'PRJ-2026-004', sector: 'construction' }, 'en')).toMatchObject({ kind: 'project', name: 'PRJ-2026-004' });
    expect(dimensionInfo({ dimension: '4521 BR', sector: 'logistics', refType: 'fuel_log' }, 'en')!.kind).toBe('truck');
    expect(dimensionInfo({ dimension: 'CL-001', sector: 'logistics', refType: 'freight_invoice' }, 'en')!.kind).toBe('client');
    expect(dimensionInfo({ sector: 'logistics' }, 'en')).toBeNull();
  });

  it('attributes a posting to an employee, or to nobody for seeds and summaries', () => {
    expect(posterId({ postedBy: 'LG-1004' })).toBe('LG-1004');
    expect(posterId({ postedBy: 'system' })).toBeNull();
    expect(posterId({})).toBeNull();
  });

  it('reads a daily summary written by the ledger like any other posting', () => {
    const summary = entry({ sector: 'restaurant', category: 'FOOD_SALES', kind: 'revenue', amount: 420_000, vat: 21_000, date: '2026-03-07', source: 'compaction', refType: 'daily_summary', postedBy: 'system', summaryOf: 132 });
    const withSummary = [...ledger, summary];
    expect(applyLedgerFilters(withSummary, { ...NONE, source: 'compaction' })).toEqual([summary]);
    expect(isLedgerSource('compaction')).toBe(true);
    expect(refTypeLabel('daily_summary', 'ar')).toBe('ملخص يومي');
    expect(ledgerTotals(withSummary).revenue).toBe(ledgerTotals(ledger).revenue + 420_000);
  });

  it('links a reversal and the posting it reverses', () => {
    const index = buildReversalIndex(ledger);
    const reversal = ledger.find((entry) => entry.reversalOf)!;
    const original = index.byId.get(reversal.reversalOf!)!;
    expect(original.ref).toBe('FINV-2026-00002');
    expect(index.reversedBy.get(original.id)).toBe(reversal);
    expect(index.reversedBy.size).toBe(1);
  });
});

describe('links into the ledger explorer', () => {
  it('builds the query the explorer honours', () => {
    expect(ledgerQuery({ sector: 'logistics', category: 'FUEL', kind: 'direct_cost', range: { from: '2026-01-01', to: '2026-03-31' } })).toBe(
      'sector=logistics&kind=direct_cost&category=FUEL&from=2026-01-01&to=2026-03-31',
    );
    expect(ledgerQuery({ ref: 'INV 1' })).toBe('ref=INV+1');
    expect(withQuery('/group/ledger', '')).toBe('/group/ledger');
    expect(withQuery('/group/ledger', 'ref=X')).toBe('/group/ledger?ref=X');
  });
});
