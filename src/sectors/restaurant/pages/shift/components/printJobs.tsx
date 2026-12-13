/** The print jobs of the orders register: the receipt reprint and the refund note, ready for the 80mm preview. */
import { nowISO } from '@/core/date';
import type { I18n } from '@/core/i18n';
import type { BranchConfig, Order, VatMode } from '@/sectors/restaurant/data';
import { ReceiptDoc, RefundNoteDoc } from '../docs';
import { m } from '../messages';
import { staffBi } from './common';
import type { PrintJob } from './PrintHost';

export interface OrderPrintContext {
  tr: I18n['tr'];
  vat: VatMode;
  /** Restaurant branch of the order. */
  branch?: BranchConfig;
  /** Label of the order's dine-in table. */
  tableLabel?: string;
}

/** Reprint of a paid (or refunded) order's receipt, marked with the time of the reprint. */
export function receiptJob(order: Order, { tr, vat, branch, tableLabel }: OrderPrintContext): PrintJob | null {
  if (!order.receiptNo) return null;
  return {
    title: tr(m.receiptPreview, { number: order.receiptNo }),
    fileName: order.receiptNo,
    doc: (
      <ReceiptDoc
        order={order}
        branch={branch}
        vat={vat}
        cashier={order.cashierId ? staffBi(order.cashierId) : undefined}
        tableLabel={tableLabel}
        reprintedAt={nowISO()}
      />
    ),
  };
}

/** The refund note of a refunded receipt, for the guest to sign. */
export function refundNoteJob(order: Order, { tr, branch }: Pick<OrderPrintContext, 'tr' | 'branch'>): PrintJob | null {
  if (!order.refund) return null;
  const number = order.receiptNo ?? order.number;
  return {
    title: tr(m.refundNotePreview, { number }),
    fileName: `refund-${number}`,
    doc: (
      <RefundNoteDoc
        order={order}
        branch={branch}
        by={order.void ? staffBi(order.void.by) : undefined}
        approvedBy={order.void ? staffBi(order.void.approvedBy) : undefined}
      />
    ),
  };
}
