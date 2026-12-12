import { describe, expect, it } from 'vitest';
import { listLedgerCategories } from '@/core/ledger';
import type { Msg } from '@/core/types';
import {
  CASH_MOVEMENT_KINDS,
  CASH_MOVEMENT_LABELS,
  COMPLIANCE_DOC_TYPES,
  COMPLIANCE_TYPE_LABELS,
  DELIVERY_CHANNEL_LABELS,
  DELIVERY_CHANNELS,
  DOC_PREFIXES,
  errorMessage,
  EXPIRY_STATUS_LABELS,
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  INGREDIENT_UNIT_LABELS,
  INGREDIENT_UNITS,
  KDS_STATE_LABELS,
  KDS_STATES,
  LEDGER,
  LINE_STATUS_LABELS,
  LINE_STATUSES,
  MENU_CLASS_HINTS,
  MENU_CLASS_LABELS,
  ORDER_MODE_LABELS,
  ORDER_MODES,
  ORDER_STATUS_LABELS,
  OVERHEAD_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  rc,
  RESTAURANT_ERRORS,
  RESTAURANT_ROLES,
  RESTOCK_PAYMENT_METHOD_LABELS,
  RESTOCK_PAYMENT_METHODS,
  RESTOCK_PAYMENT_STATUS_LABELS,
  REVENUE_CLASS_LABELS,
  SHIFT_STATUS_LABELS,
  STATION_LABELS,
  STATIONS,
  STOCK_STATUS_LABELS,
  TABLE_STATUS_LABELS,
  TABLE_ZONE_LABELS,
  TABLE_ZONES,
  WASTAGE_REASON_LABELS,
  WASTAGE_REASONS,
  WEEKDAY_LABELS,
  WEEKDAY_SHORT_LABELS,
} from '..';

const ARABIC = /[؀-ۿ]/;

function expectBilingual(messages: Record<string, Msg> | readonly Msg[], opts: { arabicScript?: boolean } = {}): void {
  const entries = Array.isArray(messages) ? (messages as readonly Msg[]).map((m, i) => [String(i), m] as const) : Object.entries(messages as Record<string, Msg>);
  expect(entries.length).toBeGreaterThan(0);
  for (const [key, message] of entries) {
    expect(message.en.trim(), key).not.toBe('');
    expect(message.ar.trim(), key).not.toBe('');
    if (opts.arabicScript !== false) expect(message.ar, key).toMatch(ARABIC);
    // Sentence case, no shouting, no arrows, no middle-dot joins.
    expect(message.en, key).not.toMatch(/[→←·]/);
    expect(message.ar, key).not.toMatch(/[→←·]/);
    expect(message.en === message.en.toUpperCase() && message.en.length > 3, key).toBe(false);
  }
}

describe('restaurant vocabulary', () => {
  it('labels every enumeration in both languages', () => {
    const complete = <K extends string>(labels: Record<K, Msg>, keys: readonly K[]) => {
      expect(Object.keys(labels).sort()).toEqual([...keys].sort());
      expectBilingual(labels);
    };
    complete(ORDER_MODE_LABELS, ORDER_MODES);
    complete(LINE_STATUS_LABELS, LINE_STATUSES);
    complete(KDS_STATE_LABELS, KDS_STATES);
    complete(STATION_LABELS, STATIONS);
    complete(TABLE_ZONE_LABELS, TABLE_ZONES);
    complete(PAYMENT_METHOD_LABELS, PAYMENT_METHODS);
    complete(DELIVERY_CHANNEL_LABELS, DELIVERY_CHANNELS);
    complete(CASH_MOVEMENT_LABELS, CASH_MOVEMENT_KINDS);
    complete(INGREDIENT_UNIT_LABELS, INGREDIENT_UNITS);
    complete(INGREDIENT_CATEGORY_LABELS, INGREDIENT_CATEGORIES);
    complete(WASTAGE_REASON_LABELS, WASTAGE_REASONS);
    complete(RESTOCK_PAYMENT_METHOD_LABELS, RESTOCK_PAYMENT_METHODS);
    complete(COMPLIANCE_TYPE_LABELS, COMPLIANCE_DOC_TYPES);
    for (const labels of [
      ORDER_STATUS_LABELS,
      TABLE_STATUS_LABELS,
      SHIFT_STATUS_LABELS,
      STOCK_STATUS_LABELS,
      RESTOCK_PAYMENT_STATUS_LABELS,
      EXPIRY_STATUS_LABELS,
      REVENUE_CLASS_LABELS,
      MENU_CLASS_LABELS,
      MENU_CLASS_HINTS,
      OVERHEAD_LABELS,
    ]) {
      expectBilingual(labels);
    }
    expect(WEEKDAY_LABELS).toHaveLength(7);
    expect(WEEKDAY_SHORT_LABELS).toHaveLength(7);
    expectBilingual(WEEKDAY_LABELS);
    expectBilingual(WEEKDAY_SHORT_LABELS);
    expect(WEEKDAY_LABELS[5]).toEqual({ en: 'Friday', ar: 'الجمعة' });
    expectBilingual(rc, { arabicScript: false }); // "Z-report" keeps its Latin letter
  });

  it('explains every error code in both languages', () => {
    expectBilingual(RESTAURANT_ERRORS);
    expect(Object.keys(RESTAURANT_ERRORS).length).toBeGreaterThan(90);
    for (const [code, message] of Object.entries(RESTAURANT_ERRORS)) {
      expect(code).toMatch(/^[a-z_]+$/);
      expect(message.en, code).toMatch(/[.?]$/);
      expect(message.ar, code).toMatch(/[.؟]$/);
      expect(message.en, code).not.toContain(code);
    }
    expect(errorMessage('no_open_shift')).toEqual({ en: 'Open a shift before taking payment.', ar: 'افتح الوردية قبل تحصيل المبالغ.' });
  });
});

describe('ledger categories and permissions', () => {
  it('registers the sector chart of accounts with the group ledger', () => {
    const categories = listLedgerCategories('restaurant');
    const kindOf = (code: string) => categories.find((c) => c.code === code)?.kind;
    expect(categories.map((c) => c.code).sort()).toEqual(Object.keys(LEDGER).sort());
    for (const code of ['FOOD_SALES', 'BEVERAGE_SALES', 'DELIVERY_SALES']) expect(kindOf(code)).toBe('revenue');
    for (const code of ['FOOD_COST', 'WASTAGE', 'DELIVERY_COMMISSION']) expect(kindOf(code)).toBe('direct_cost');
    for (const code of ['SALARIES', 'RENT', 'UTILITIES', 'LICENSES_OTHER']) expect(kindOf(code)).toBe('overhead');
    for (const category of categories) {
      expect(category.ar).toMatch(ARABIC);
      expect(category.en).not.toBe('');
    }
    expect(DOC_PREFIXES).toEqual(['ORD', 'RC', 'SHF', 'RST', 'WST', 'EXP']);
  });

  it('keeps payments and approvals away from waiters and the kitchen', () => {
    expect(RESTAURANT_ROLES.orders).toEqual(['restaurant_manager', 'cashier', 'waiter']);
    expect(RESTAURANT_ROLES.payments).toEqual(['restaurant_manager', 'cashier']);
    expect(RESTAURANT_ROLES.approve).toEqual(['restaurant_manager']);
    expect(RESTAURANT_ROLES.kitchenKds).toEqual(['restaurant_manager', 'chef']);
    expect(RESTAURANT_ROLES.baristaKds).toEqual(['restaurant_manager', 'barista']);
    expect(RESTAURANT_ROLES.wastage).toEqual(['restaurant_manager', 'chef', 'barista']);
  });
});
