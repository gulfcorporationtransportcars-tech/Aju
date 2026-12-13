/**
 * Print bill: the pro-forma bill of an open order on 80mm paper — the receipt's layout, titled as a pro-forma
 * bill, without tenders. Opening it marks the order "bill printed", which the floor map shows on the table until
 * the bill changes.
 */
import { useEffect, useRef, useState } from 'react';
import { nowISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { PrintPreview } from '@/core/print';
import { useVat } from '@/core/settings';
import { Alert, Button, Modal } from '@/core/ui';
import { errorMessage, findBranch, findOrder, findTable, markBillPrinted, useRestaurantQuery, type BillError } from '@/sectors/restaurant/data';
import { m } from './messages';
import { ticketText } from './parts';
import { OrderPaper, paperName } from '@/sectors/restaurant/shared';
import type { CheckoutDialogProps } from './types';

export function BillPreview({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr } = useI18n();
  const vat = useVat();
  const order = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const branchId = order?.branchId;
  const branch = useRestaurantQuery((data) => (branchId ? findBranch(data, branchId) : undefined), [branchId]);
  const tableLabel = useRestaurantQuery((data) => findTable(data, order?.tableId, branchId)?.label, [order?.tableId, branchId]);
  const [printedAt] = useState(nowISO);
  const [refusal, setRefusal] = useState<BillError | null>(null);
  const marked = useRef(false);

  // The waiter asked for the bill: the table shows "bill printed" from now on.
  useEffect(() => {
    if (!open || marked.current) return;
    marked.current = true;
    const result = markBillPrinted(orderId);
    if (!result.ok) setRefusal(result.error);
  }, [open, orderId]);

  if (refusal || !order || order.status !== 'open') {
    const code: BillError = refusal ?? (order ? 'order_not_open' : 'order_not_found');
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.billTitle, { ticket: order ? ticketText(order) : '' })}
        size="md"
        footer={
          <Button size="touch" variant="primary" onClick={onClose}>
            {tr(common.close)}
          </Button>
        }
      >
        <Alert tone="warn">{tr(code === 'empty_order' ? m.billEmpty : errorMessage(code))}</Alert>
      </Modal>
    );
  }

  return (
    <PrintPreview open={open} onClose={onClose} title={tr(m.billTitle, { ticket: ticketText(order) })} paper="receipt80" fileName={paperName(order, 'bill')}>
      <OrderPaper order={order} kind="bill" vat={vat} branch={branch} tableLabel={tableLabel} printedAt={printedAt} />
    </PrintPreview>
  );
}
