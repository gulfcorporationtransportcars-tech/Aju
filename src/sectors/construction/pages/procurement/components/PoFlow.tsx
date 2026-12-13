/**
 * The decisions of the purchase-order flow — submit for approval, approve, reject, cancel, close with the balance
 * dropped — as one hook, so the register and the order page ask the same questions and report the same results.
 *
 * ```tsx
 * const flow = usePoFlow();
 * <Button onClick={() => flow.ask('approve', order.id)}>…</Button>
 * {flow.dialogs}
 * ```
 */
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import { ConfirmDialog, useToast } from '@/core/ui';
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  closePurchaseOrder,
  errorMessage,
  purchaseOrderReceipt,
  rejectPurchaseOrder,
  submitPurchaseOrder,
  useConstruction,
} from '@/sectors/construction/data';
import { m } from '../messages';
import { ReasonDialog } from './ReasonDialog';

export type PoDecision = 'submit' | 'approve' | 'reject' | 'cancel' | 'close';

export function usePoFlow(): { ask: (decision: PoDecision, orderId: string) => void; dialogs: ReactNode } {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  // The question stays in place while its dialog animates out; only `open` flips.
  const [pending, setPending] = useState<{ decision: PoDecision; orderId: string } | null>(null);
  const [open, setOpen] = useState(false);
  const order = useConstruction((state) => (pending ? state.purchaseOrders.find((o) => o.id === pending.orderId) : undefined));
  const supplier = useConstruction((state) => (order ? state.suppliers.find((s) => s.id === order.supplierId) : undefined));

  const close = () => setOpen(false);
  const decision = open && order ? pending?.decision : undefined;
  const number = order?.number ?? '';
  const supplierName = supplier ? L(supplier) : tr(m.unknownSupplier);

  const confirm = (run: () => { ok: true } | { ok: false; error: string }, done: string) => {
    const result = run();
    if (result.ok) toast.success(done);
    else toast.error(tr(errorMessage(result.error)));
    close();
  };
  const withReason = (run: (reason: string) => { ok: true } | { ok: false; error: string }, done: string) => (reason: string) => {
    const result = run(reason);
    if (!result.ok) return tr(errorMessage(result.error));
    toast.success(done);
    close();
    return null;
  };

  const dialogs = (
    <>
      <ConfirmDialog
        open={decision === 'submit'}
        title={tr(m.submitTitle, { number })}
        message={order ? tr(m.submitBody, { total: money(order.total), supplier: supplierName }) : undefined}
        confirmLabel={tr(m.submitForApproval)}
        onCancel={close}
        onConfirm={() => order && confirm(() => submitPurchaseOrder(order.id), tr(m.poSubmitted, { number }))}
      />
      <ConfirmDialog
        open={decision === 'approve'}
        title={tr(m.approveTitle, { number })}
        message={order ? tr(m.approveBody, { total: money(order.total), supplier: supplierName }) : undefined}
        confirmLabel={tr(m.approve)}
        onCancel={close}
        onConfirm={() => order && confirm(() => approvePurchaseOrder(order.id), tr(m.poApproved, { number }))}
      />
      <ReasonDialog
        open={decision === 'reject'}
        onClose={close}
        title={tr(m.rejectTitle, { number })}
        description={tr(m.rejectBody)}
        confirmLabel={tr(m.reject)}
        cancelLabel={tr(m.keepOrder)}
        tone="danger"
        onSubmit={withReason((reason) => rejectPurchaseOrder(order?.id ?? '', reason), tr(m.poRejected, { number }))}
      />
      <ReasonDialog
        open={decision === 'cancel'}
        onClose={close}
        title={tr(m.cancelTitle, { number })}
        description={tr(m.cancelBody)}
        confirmLabel={tr(m.cancelOrder)}
        cancelLabel={tr(m.keepOrder)}
        tone="danger"
        onSubmit={withReason((reason) => cancelPurchaseOrder(order?.id ?? '', reason), tr(m.poCancelled, { number }))}
      />
      <ReasonDialog
        open={decision === 'close'}
        onClose={close}
        title={tr(m.closeTitle, { number })}
        description={order ? tr(m.closeBody, { value: money(purchaseOrderReceipt(order).outstandingValue) }) : undefined}
        confirmLabel={tr(m.closeShort)}
        cancelLabel={tr(m.keepOrder)}
        onSubmit={withReason((reason) => closePurchaseOrder(order?.id ?? '', reason), tr(m.poClosed, { number }))}
      />
    </>
  );

  return {
    ask: (next, orderId) => {
      setPending({ decision: next, orderId });
      setOpen(true);
    },
    dialogs,
  };
}
