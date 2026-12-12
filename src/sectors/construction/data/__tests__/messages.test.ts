import { describe, expect, it } from 'vitest';
import { createI18n } from '@/core/i18n';
import {
  CAN,
  LEDGER,
  SKU_CATEGORIES,
  UNITS,
  errorMessage,
  errorMessages,
  insufficientStockSku,
  invoiceStatusLabels,
  quotationStatusLabels,
  skuCategoryLabels,
  unitLabels,
  vocab,
} from '../index';
import * as messages from '../messages';
import { listLedgerCategories } from '@/core/ledger';

const ARABIC = /[؀-ۿ]/;

describe('sector vocabulary', () => {
  it('gives every label and error message in both languages', () => {
    const maps = Object.entries(messages).filter(([name]) => name.endsWith('Labels') || name === 'vocab' || name === 'errorMessages');
    expect(maps.length).toBeGreaterThan(25);
    for (const [name, map] of maps) {
      for (const [key, msg] of Object.entries(map as Record<string, { en: string; ar: string }>)) {
        expect(msg.en.trim(), `${name}.${key}.en`).not.toBe('');
        expect(ARABIC.test(msg.en), `${name}.${key}.en`).toBe(false);
        expect(ARABIC.test(msg.ar), `${name}.${key}.ar`).toBe(true);
      }
    }
    for (const section of messages.BOQ_SECTIONS) {
      expect(ARABIC.test(section.section_ar) && !ARABIC.test(section.section_en)).toBe(true);
    }
    expect(Object.keys(skuCategoryLabels)).toEqual([...SKU_CATEGORIES]);
    expect(Object.keys(unitLabels)).toEqual(UNITS);
    expect(Object.keys(quotationStatusLabels)).toContain('expired');
    expect(Object.keys(invoiceStatusLabels)).toEqual(expect.arrayContaining(['void', 'overdue', 'partially_paid']));
    expect(createI18n('ar').tr(vocab.deliveryChallan)).toBe('إشعار تسليم');
    expect(createI18n('en').tr(vocab.ipc)).toBe('Interim payment certificate');
  });

  it('turns any store error code into a bilingual message', () => {
    expect(errorMessage('credit_limit_exceeded')).toBe(errorMessages.credit_limit_exceeded);
    const shortage = errorMessage('insufficient_stock:CEM-OPC-50');
    expect(shortage.en).toContain('CEM-OPC-50');
    expect(shortage.ar).toContain('CEM-OPC-50');
    expect(ARABIC.test(shortage.ar)).toBe(true);
    expect(insufficientStockSku('insufficient_stock:STL-RB-12')).toBe('STL-RB-12');
    expect(insufficientStockSku('forbidden')).toBeUndefined();
    const unknown = errorMessage('something_new');
    expect(unknown.en).not.toBe('');
    expect(ARABIC.test(unknown.ar)).toBe(true);
  });

  it('registers the ledger categories with the group ledger and keeps role lists inside the division', () => {
    const registered = listLedgerCategories('construction');
    expect(registered.map((c) => c.code).sort()).toEqual(Object.keys(LEDGER).sort());
    expect(registered.filter((c) => c.kind === 'revenue').map((c) => c.code).sort()).toEqual(['CONTRACT_REVENUE', 'MATERIAL_SALES']);
    expect(registered.filter((c) => c.kind === 'overhead').map((c) => c.code).sort()).toEqual(['ADMIN', 'RENT_UTILITIES', 'SALARIES']);
    for (const c of registered) expect(ARABIC.test(c.ar) && !ARABIC.test(c.en)).toBe(true);
    const division = ['construction_manager', 'sales_officer', 'procurement_officer', 'storekeeper', 'site_engineer', 'quantity_surveyor'];
    for (const [permission, roles] of Object.entries(CAN)) {
      expect(roles, permission).toContain('construction_manager');
      expect(roles.every((role) => division.includes(role)), permission).toBe(true);
    }
    expect(CAN.approveRequisition).toEqual(['construction_manager']);
    expect(CAN.approvePurchase).toEqual(['construction_manager']);
    expect(CAN.approveVariation).toEqual(['construction_manager']);
  });
});
