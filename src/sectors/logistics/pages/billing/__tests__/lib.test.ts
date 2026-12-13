import { describe, expect, it } from 'vitest';
import { todayISO } from '@/core/date';
import { omr } from '@/core/money';
import { ALL_TIME, seedLogisticsData } from '@/sectors/logistics/data';
import { buildInvoiceRows, csvAmount, formatQuantity, invoiceNet, isOpenPeriod, monthsBetween, placeName, resolvePeriod, shortPlaceName, waybillsText } from '../lib';

describe('billing presentation helpers', () => {
  it('resolves period presets against a given day', () => {
    const today = '2026-12-13';
    expect(resolvePeriod({ preset: 'all', from: '', to: '' }, today)).toEqual(ALL_TIME);
    expect(resolvePeriod({ preset: 'month', from: '', to: '' }, today)).toEqual({ from: '2026-12-01', to: today });
    expect(resolvePeriod({ preset: 'last30', from: '', to: '' }, today)).toEqual({ from: '2026-11-14', to: today });
    expect(resolvePeriod({ preset: 'last90', from: '', to: '' }, today)).toEqual({ from: '2026-09-15', to: today });
    expect(resolvePeriod({ preset: 'custom', from: '2026-03-01', to: '2026-03-31' }, today)).toEqual({ from: '2026-03-01', to: '2026-03-31' });
  });

  it('leaves an unfinished custom range open on the missing side', () => {
    const half = resolvePeriod({ preset: 'custom', from: '2026-03-01', to: '' }, '2026-12-13');
    expect(half).toEqual({ from: '2026-03-01', to: ALL_TIME.to });
    expect(isOpenPeriod(half)).toBe(false);
    expect(isOpenPeriod(resolvePeriod({ preset: 'custom', from: '', to: '' }, '2026-12-13'))).toBe(true);
  });

  it('counts waybills with the right Arabic plural', () => {
    expect(waybillsText(1, 'en')).toBe('1 waybill');
    expect(waybillsText(4, 'en')).toBe('4 waybills');
    expect(waybillsText(1, 'ar')).toBe('بوليصة شحن واحدة');
    expect(waybillsText(2, 'ar')).toBe('بوليصتا شحن');
    expect(waybillsText(7, 'ar')).toBe('7 بوالص شحن');
    expect(waybillsText(11, 'ar')).toBe('11 بوليصة شحن');
    expect(waybillsText(103, 'ar')).toBe('103 بوالص شحن');
  });

  it('lists the months of a contract period, both ends included', () => {
    expect(monthsBetween('2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsBetween('2026-05-01', '2026-05-31')).toEqual(['2026-05']);
    expect(monthsBetween('2026-06-01', '2026-05-31')).toEqual([]);
  });

  it('formats amounts and quantities for CSV and tables', () => {
    expect(csvAmount(omr(1234.5))).toBe('1234.500');
    expect(csvAmount(0)).toBe('0.000');
    expect(formatQuantity(215)).toBe('215');
    expect(formatQuantity(27.456)).toBe('27.46');
    expect(formatQuantity(1055, 0)).toBe('1,055');
  });

  it('names places in both languages and drops the bracketed qualifier on request', () => {
    expect(shortPlaceName('Muscat (Rusayl logistics)')).toBe('Muscat');
    expect(placeName('sur', 'en')).toBe('Sur');
    expect(placeName('sur', 'ar')).toBe('صور');
    expect(placeName('nowhere', 'en')).toBe('nowhere');
    expect(placeName(null, 'en')).toBe('');
  });

  it('builds register rows that agree with the invoices, newest first', () => {
    const data = seedLogisticsData();
    const today = todayISO();
    const rows = buildInvoiceRows(data.invoices, data.clients, today);
    expect(rows).toHaveLength(data.invoices.length);
    for (let index = 1; index < rows.length; index += 1) {
      expect(rows[index - 1]!.invoice.date >= rows[index]!.invoice.date).toBe(true);
    }
    for (const row of rows) {
      expect(row.net + row.vat).toBe(row.total);
      expect(row.net).toBe(invoiceNet(row.invoice));
      expect(row.balance).toBe(row.invoice.status === 'void' ? 0 : row.total - row.paid);
      expect(row.searchText).toContain(row.invoice.number);
      if (row.displayStatus === 'overdue') expect(row.daysPastDue).toBeGreaterThan(0);
      if (row.displayStatus === 'paid') expect(row.balance).toBe(0);
    }
    const overdue = rows.filter((row) => row.displayStatus === 'overdue');
    expect(overdue.length).toBeGreaterThan(0);
  });
});
