import { beforeEach, describe, expect, it } from 'vitest';
import { todayISO } from '@/core/date';
import { payRestockInvoice, receiveRestock, setRecipe } from '..';
import { data, errorOf, must, resetAll, signIn } from './helpers';

beforeEach(resetAll);

describe('the chef in the kitchen office', () => {
  it('records a supplier delivery on account, but cannot pay the supplier', () => {
    signIn('chef');
    const lines = [{ ingredientId: 'ing_chicken', qty: 5000, packCost: 8250 }];
    expect(errorOf(receiveRestock({ supplier: 'Seeb Butchery', supplierInvoiceNo: 'SB-7', date: todayISO(), lines, paid: 'cash' }))).toBe('forbidden');
    const invoice = must(receiveRestock({ supplier: 'Seeb Butchery', supplierInvoiceNo: 'SB-7', date: todayISO(), lines }));
    expect(invoice).toMatchObject({ paymentStatus: 'unpaid', receivedBy: 'RC-3004' });
    expect(errorOf(payRestockInvoice(invoice.id, { amount: invoice.total, method: 'cash' }))).toBe('forbidden');
  });

  it('changes a dish recipe', () => {
    signIn('chef');
    must(setRecipe('cake', null, [{ ingredientId: 'ing_flour', qty: 90 }]));
    expect(data().recipes.find((r) => r.itemId === 'cake' && !r.sizeId)?.lines).toEqual([{ ingredientId: 'ing_flour', qty: 90 }]);
  });
});
