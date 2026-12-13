import { describe, expect, it } from 'vitest';
import { omr } from '@/core/money';
import {
  describeVatChange,
  EXAMPLE_MENU_PRICE,
  EXAMPLE_NET,
  fiscalPosition,
  formatRate,
  formatSize,
  measureStores,
  mergeUsage,
  storageUsage,
  storeLabel,
  validateVatRate,
  vatDraftChanged,
  vatExample,
  type ReadableStorage,
  type VatSettings,
} from '../settings/lib';

const standard: VatSettings = { vatEnabled: true, vatRatePct: 5, menuPricesIncludeVat: true };

describe('VAT settings', () => {
  it('accepts rates from 0 to 100 only', () => {
    expect(validateVatRate(5)).toBeNull();
    expect(validateVatRate(0)).toBeNull();
    expect(validateVatRate(100)).toBeNull();
    expect(validateVatRate(null)).toBe('required');
    expect(validateVatRate(Number.NaN)).toBe('required');
    expect(validateVatRate(-1)).toBe('range');
    expect(validateVatRate(100.5)).toBe('range');
  });

  it('knows when the draft differs from what is saved', () => {
    expect(vatDraftChanged(standard, { ...standard })).toBe(false);
    expect(vatDraftChanged(standard, { ...standard, vatRatePct: 7.5 })).toBe(true);
    expect(vatDraftChanged(standard, { ...standard, vatRatePct: null })).toBe(true);
    expect(vatDraftChanged(standard, { ...standard, menuPricesIncludeVat: false })).toBe(true);
  });

  it('works the example with the document arithmetic', () => {
    const inclusive = vatExample(standard);
    expect(inclusive.ratePct).toBe(5);
    expect(inclusive.invoice).toMatchObject({ taxable: EXAMPLE_NET, vat: omr(5), total: omr(105) });
    // 2.500 inclusive of 5% VAT: 2.381 net + 0.119 VAT, never a baisa lost.
    expect(inclusive.menu).toMatchObject({ taxable: 2381, vat: 119, total: EXAMPLE_MENU_PRICE });

    const exclusive = vatExample({ ...standard, menuPricesIncludeVat: false });
    expect(exclusive.menu).toMatchObject({ taxable: EXAMPLE_MENU_PRICE, vat: 125, total: 2625 });

    const higher = vatExample({ ...standard, vatRatePct: 7.5 });
    expect(higher.invoice.vat).toBe(omr(7.5));
    expect(higher.invoice.total).toBe(omr(107.5));
  });

  it('charges nothing while VAT is off or the rate is not valid', () => {
    for (const draft of [{ ...standard, vatEnabled: false }, { ...standard, vatRatePct: null }, { ...standard, vatRatePct: 250 }]) {
      const example = vatExample(draft);
      expect(example.ratePct).toBe(0);
      expect(example.invoice).toMatchObject({ vat: 0, total: EXAMPLE_NET });
      expect(example.menu).toMatchObject({ vat: 0, total: EXAMPLE_MENU_PRICE });
    }
  });

  it('describes a change for the audit trail, one clause per setting', () => {
    expect(describeVatChange(standard, { ...standard })).toBeNull();

    const rate = describeVatChange(standard, { ...standard, vatRatePct: 7.5 })!;
    expect(rate.summary.en).toBe('Tax settings changed: VAT rate changed from 5% to 7.5%');
    expect(rate.summary.ar).toContain('من 5% إلى 7.5%');
    expect(rate.meta).toMatchObject({ vatRatePct: 7.5, previousVatRatePct: 5, vatEnabled: true, previousVatEnabled: true });

    const all = describeVatChange(standard, { vatEnabled: false, vatRatePct: 0, menuPricesIncludeVat: false })!;
    expect(all.summary.en).toBe('Tax settings changed: VAT switched off; VAT rate changed from 5% to 0%; restaurant menu prices now exclude VAT');
    expect(all.summary.ar.split('؛')).toHaveLength(3);
    expect(formatRate(5)).toBe('5');
    expect(formatRate(12.25)).toBe('12.25');
  });
});

describe('fiscal year position', () => {
  it('counts the days to the 31 December close', () => {
    expect(fiscalPosition('2026-12-13')).toEqual({
      year: 2026,
      start: '2026-01-01',
      end: '2026-12-31',
      totalDays: 365,
      elapsedDays: 347,
      remainingDays: 18,
    });
    expect(fiscalPosition('2026-12-31')).toMatchObject({ remainingDays: 0, elapsedDays: 365 });
    expect(fiscalPosition('2027-01-01')).toMatchObject({ year: 2027, elapsedDays: 1, remainingDays: 364 });
    expect(fiscalPosition('2028-03-01')).toMatchObject({ totalDays: 366 });
  });
});

describe('storage usage', () => {
  function fakeStorage(items: Record<string, string>): ReadableStorage {
    const keys = Object.keys(items);
    return { length: keys.length, key: (index) => keys[index] ?? null, getItem: (key) => items[key] ?? null };
  }

  it('lists only the platform stores, largest first, counting key and value', () => {
    const usage = storageUsage(
      fakeStorage({ 'darwas:v1:auth': 'x'.repeat(100), 'other-app': 'y'.repeat(9999), 'darwas:v1:ledger': 'z'.repeat(5000), 'darwas:v1:settings': '{}' }),
    );
    expect(usage.map((store) => store.name)).toEqual(['ledger', 'auth', 'settings']);
    expect(usage[0]).toEqual({ key: 'darwas:v1:ledger', name: 'ledger', chars: 'darwas:v1:ledger'.length + 5000 });
    expect(storageUsage(fakeStorage({}))).toEqual([]);
  });

  it('measures a store as the text it saves under its key, honouring partialize', () => {
    const plain = { getState: () => ({ a: 1, run: () => {} }), persist: { getOptions: () => ({ name: 'darwas:v1:plain', version: 2 }) } };
    const partial = {
      getState: () => ({ keep: 'yes', drop: 'x'.repeat(500) }),
      persist: { getOptions: () => ({ name: 'darwas:v1:partial', version: 1, partialize: (state: { keep: string }) => ({ keep: state.keep }) }) },
    };
    const unnamed = { getState: () => ({}), persist: { getOptions: () => ({}) } };
    const usage = measureStores([plain, partial as never, unnamed]);
    expect(usage.map((store) => store.name).sort()).toEqual(['partial', 'plain']);
    expect(usage.find((store) => store.name === 'plain')!.chars).toBe('darwas:v1:plain'.length + '{"state":{"a":1},"version":2}'.length);
    expect(usage.find((store) => store.name === 'partial')!.chars).toBe('darwas:v1:partial'.length + '{"state":{"keep":"yes"},"version":1}'.length);
  });

  it('merges sources by key, the first source winning', () => {
    const onDevice = [{ key: 'darwas:v1:auth', name: 'auth', chars: 900 }];
    const measured = [
      { key: 'darwas:v1:auth', name: 'auth', chars: 950 },
      { key: 'darwas:v1:ledger', name: 'ledger', chars: 4000 },
    ];
    expect(mergeUsage(onDevice, measured)).toEqual([measured[1], onDevice[0]]);
    expect(storeLabel('archive:audit-3').en).toBe('Audit archive, segment 3');
  });

  it('formats sizes and names stores', () => {
    expect(formatSize(477)).toBe('477 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(2621440)).toBe('2.50 MB');
    expect(storeLabel('ledger').en).toBe('Group ledger');
    expect(storeLabel('audit').ar).toBe('سجل التدقيق');
    expect(storeLabel('logistics-fleet').en).toBe('Logistics (fleet)');
    expect(storeLabel('something-else').en).toBe('something else');
  });
});
