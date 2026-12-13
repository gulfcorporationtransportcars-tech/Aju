/** One look per status, the same wherever the status appears. */
import { describe, expect, it } from 'vitest';
import {
  allocationStatusLabels,
  equipmentStatusLabels,
  invoiceStatusLabels,
  ipcStatusLabels,
  projectStatusLabels,
  purchaseOrderStatusLabels,
  quotationStatusLabels,
  requisitionStatusLabels,
  salesOrderStatusLabels,
  settlementStatusLabels,
  stockStatusLabels,
  subcontractStatusLabels,
  variationStatusLabels,
} from '@/sectors/construction/data';
import {
  ALLOCATION_LOOK,
  EQUIPMENT_LOOK,
  INVOICE_LOOK,
  IPC_LOOK,
  ORDER_LOOK,
  PO_LOOK,
  PROJECT_LOOK,
  QUOTATION_LOOK,
  REQUISITION_LOOK,
  SETTLEMENT_LOOK,
  STOCK_LOOK,
  SUBCONTRACT_LOOK,
  VARIATION_LOOK,
  iconsOf,
  tonesOf,
} from '../status';

describe('status looks', () => {
  it('give every status the data layer labels a tone and an icon', () => {
    const pairs: [Record<string, unknown>, Record<string, { tone: string; icon: unknown }>][] = [
      [quotationStatusLabels, QUOTATION_LOOK],
      [salesOrderStatusLabels, ORDER_LOOK],
      [invoiceStatusLabels, INVOICE_LOOK],
      [purchaseOrderStatusLabels, PO_LOOK],
      [settlementStatusLabels, SETTLEMENT_LOOK],
      [stockStatusLabels, STOCK_LOOK],
      [projectStatusLabels, PROJECT_LOOK],
      [requisitionStatusLabels, REQUISITION_LOOK],
      [equipmentStatusLabels, EQUIPMENT_LOOK],
      [allocationStatusLabels, ALLOCATION_LOOK],
      [subcontractStatusLabels, SUBCONTRACT_LOOK],
      [variationStatusLabels, VARIATION_LOOK],
      [ipcStatusLabels, IPC_LOOK],
    ];
    for (const [labels, looks] of pairs) {
      for (const status of Object.keys(labels)) {
        expect(looks[status], status).toBeDefined();
        expect(looks[status]!.tone).toBeTruthy();
        expect(looks[status]!.icon).toBeTruthy();
      }
    }
  });

  it('settle money the same way on invoices, supplier bills and payment certificates', () => {
    for (const status of ['unpaid', 'partially_paid', 'paid', 'overdue'] as const) expect(INVOICE_LOOK[status]).toEqual(SETTLEMENT_LOOK[status]);
    expect(IPC_LOOK.partially_paid).toEqual(SETTLEMENT_LOOK.partially_paid);
    expect(IPC_LOOK.paid).toEqual(SETTLEMENT_LOOK.paid);
  });

  it('split a look map into tone and icon maps', () => {
    expect(tonesOf(VARIATION_LOOK)).toEqual({ proposed: 'warn', approved: 'good', rejected: 'bad' });
    expect(iconsOf(VARIATION_LOOK).approved).toBe(VARIATION_LOOK.approved.icon);
  });
});
