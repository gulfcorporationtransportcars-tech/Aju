import { describe, expect, it } from 'vitest';
import { omr } from '@/core/money';
import {
  coldUsage,
  describeVatChange,
  EXAMPLE_MENU_PRICE,
  EXAMPLE_NET,
  fiscalPosition,
  formatRate,
  formatSize,
  isUnusualVatRate,
  mergeUsage,
  storageBackendOf,
  storeLabel,
  usageFromSizes,
  validateVatRate,
  vatChangeLines,
  vatDraftChanged,
  vatExample,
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

  it('lists what a save changes, for the confirmation, and flags an unusual rate', () => {
    expect(vatChangeLines(standard, { ...standard })).toEqual([]);
    // "7,5" typed in the rate field reads as 75: the confirmation names both rates.
    expect(vatChangeLines(standard, { ...standard, vatRatePct: 75 })).toEqual([{ kind: 'rate', from: 5, to: 75 }]);
    expect(vatChangeLines(standard, { vatEnabled: false, vatRatePct: 5, menuPricesIncludeVat: false }).map((line) => line.kind)).toEqual([
      'disabled',
      'menuExclusive',
    ]);
    expect(vatChangeLines({ ...standard, vatEnabled: false }, standard)).toEqual([{ kind: 'enabled' }]);
    expect(isUnusualVatRate(75)).toBe(true);
    expect(isUnusualVatRate(25)).toBe(false);
    expect(isUnusualVatRate(7.5)).toBe(false);
    expect(isUnusualVatRate(null)).toBe(false);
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
  it('lists the data stores the device reports, largest first, without its sync markers', () => {
    // What `deviceStorageSizes()` returns, plus markers a store must never show as data even if they reach it.
    const usage = usageFromSizes({
      'darwas:v1:auth': 100,
      'darwas:v1:ledger': 5000,
      'darwas:v1:settings': 2,
      'darwas:v1:rev:ledger': 50,
      'darwas:v1:live:ledger': 9000,
      'darwas:v1:tick:mxla5zfis0x2f1': 42,
      'darwas:v1:reset-pending': 1,
      'other-app': 9999,
    });
    expect(usage.map((store) => store.name)).toEqual(['ledger', 'auth', 'settings']);
    expect(usage[0]).toEqual({ key: 'darwas:v1:ledger', name: 'ledger', chars: 5000 });
    expect(usageFromSizes({})).toEqual([]);
  });

  it('sizes an archive segment by its saved text and merges sources by key, the first source winning', () => {
    expect(coldUsage('darwas:v1:archive:audit-3', 'x'.repeat(1200))).toEqual({ key: 'darwas:v1:archive:audit-3', name: 'archive:audit-3', chars: 1200 });
    expect(coldUsage('darwas:v1:archive:audit-4', null).chars).toBe(0);
    const onDevice = [{ key: 'darwas:v1:auth', name: 'auth', chars: 900 }];
    const later = [
      { key: 'darwas:v1:auth', name: 'auth', chars: 950 },
      { key: 'darwas:v1:ledger', name: 'ledger', chars: 4000 },
    ];
    expect(mergeUsage(onDevice, later)).toEqual([later[1], onDevice[0]]);
    expect(storeLabel('archive:audit-3').en).toBe('Audit archive, segment 3');
  });

  it('formats sizes and names every store in both languages', () => {
    expect(formatSize(477)).toBe('477 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(2621440)).toBe('2.50 MB');
    expect(storeLabel('ledger').en).toBe('Group ledger');
    expect(storeLabel('audit').ar).toBe('سجل التدقيق');
    expect(storeLabel('logistics-fleet').en).toBe('Logistics (fleet)');
    expect(storeLabel('restaurant-kds-prefs')).toEqual({ en: 'Kitchen display preferences', ar: 'تفضيلات شاشة المطبخ' });
    expect(storeLabel('something-else')).toEqual({ en: 'Other data (something else)', ar: 'بيانات أخرى (something else)' });
    // Every key the platform writes today has a name of its own.
    for (const name of ['auth', 'audit', 'ledger', 'settings', 'numbering', 'logistics', 'construction', 'restaurant', 'restaurant-pos-ui', 'ui-rail', 'last-session', 'auth-throttle', 'signed-out']) {
      expect(storeLabel(name).en.startsWith('Other data')).toBe(false);
      expect(storeLabel(name).ar).not.toBe(storeLabel(name).en);
    }
  });

  it('names the backend the device store reports', () => {
    expect(storageBackendOf('indexeddb')).toBe('indexeddb');
    expect(storageBackendOf('localStorage')).toBe('localStorage');
    expect(storageBackendOf('memory')).toBe('memory');
    expect(storageBackendOf('something-new')).toBe('memory');
  });
});
