/**
 * Void an order. `voidOrder` has three cases, told apart by `orderNeedsVoidApproval`:
 *  - an open order nothing of which reached the kitchen is simply discarded (a confirmation, no approval);
 *  - an open order with lines at the kitchen is cancelled with a reason and manager approval — its kitchen
 *    tickets then show as cancelled;
 *  - a paid order is refunded out of the open shift with a reason and manager approval: the dialog states what
 *    is paid back and offers to return the items to stock.
 * A signed-in manager approves directly; anyone else needs a manager's PIN.
 *
 * It is the café's one void / refund dialog: the orders register opens it too, so a refund reads and works the
 * same at the till and in the register.
 */
import { useState } from 'react';
import { Ban, Trash2, Undo2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import { Alert, Button, Checkbox, cn, Modal, Money, useToast } from '@/core/ui';
import {
  currentShift,
  errorMessage,
  findOrder,
  findTable,
  orderNeedsVoidApproval,
  orderTenders,
  orderTotals,
  useRestaurantQuery,
  voidOrder,
  type Order,
  type VoidOrderError,
} from '@/sectors/restaurant/data';
import { m } from './messages';
import { ManagerApproval, ManagerNote, NoShiftAlert, OrderHeading, ReasonPicker, ticketText, useIsManager } from './parts';
import type { CheckoutDialogProps } from './types';

export interface VoidOrderModalProps extends CheckoutDialogProps {
  /** The order went through: discarded, cancelled or refunded (the order as the store now holds it). */
  onVoided?: (order: Order) => void;
}

const CANCEL_REASONS = [m.reasonGuestLeft, m.reasonKeyedWrong, m.reasonWrongOrder, m.reasonTooLong] as const;
const REFUND_REASONS = [m.reasonWrongOrder, m.reasonQuality, m.reasonChargedTwice, m.reasonWrongTender] as const;

export function VoidOrderModal({ orderId, open, onClose, onVoided }: VoidOrderModalProps) {
  const { tr, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const isManager = useIsManager();
  const live = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const branchId = live?.branchId;
  const hasShift = useRestaurantQuery((data) => !!currentShift(data, branchId ?? data.activeBranchId), [branchId]);
  const tableLabel = useRestaurantQuery((data) => findTable(data, live?.tableId, branchId)?.label, [live?.tableId, branchId]);
  // The order as it was when the void went through: the dialog keeps showing it while it closes.
  const [voided, setVoided] = useState<Order | null>(null);
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(false);
  const [refusal, setRefusal] = useState<VoidOrderError | null>(null);

  const order = voided ?? live;

  if (!order || order.status === 'void') {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.confirmCancel)}
        size="md"
        footer={
          <Button size="touch" variant="primary" onClick={onClose}>
            {tr(common.close)}
          </Button>
        }
      >
        <Alert tone="warn">{tr(errorMessage(order ? 'order_already_void' : 'order_not_found'))}</Alert>
      </Modal>
    );
  }

  const paid = order.status === 'paid';
  const needsApproval = orderNeedsVoidApproval(order);
  const total = orderTotals(order, vat).total;
  const blockedByShift = paid && !hasShift;
  const ready = reason.trim() !== '' && !blockedByShift;

  /** Void the order. Returns the refusal, or `null` when it went through. */
  const run = (managerPin?: string): VoidOrderError | null => {
    const result = voidOrder(order.id, { reason: needsApproval ? reason : '', ...(managerPin ? { managerPin } : {}), ...(paid ? { restock } : {}) });
    if (!result.ok) {
      if (result.error !== 'invalid_pin' && result.error !== 'pin_locked') setRefusal(result.error);
      return result.error;
    }
    setVoided(order);
    const ticket = ticketText(order);
    if (paid) toast.success(tr(m.receiptRefunded, { number: order.receiptNo ?? order.number }));
    else toast.success(tr(needsApproval ? m.orderCancelled : m.orderDiscarded, { ticket }));
    onClose();
    onVoided?.(result.value);
    return null;
  };

  if (!needsApproval) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        size="sm"
        title={tr(m.discardTitle, { ticket: ticketText(order) })}
        footer={
          <div className="grid w-full grid-cols-2 gap-2">
            <Button size="touch" onClick={onClose} data-autofocus="" className="px-3">
              {tr(m.keepOrder)}
            </Button>
            <Button size="touch" variant="danger" icon={Trash2} onClick={() => run()} className="px-3" data-testid="void-confirm">
              {tr(m.discardOrder)}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
          <p className="text-base text-ink-2">{tr(m.discardBody)}</p>
        </div>
      </Modal>
    );
  }

  const tenders = orderTenders(order);
  const changeReason = (value: string) => {
    setReason(value);
    setRefusal(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={isManager ? 'lg' : 'xl'}
      title={paid ? tr(m.refundTitle, { number: order.receiptNo ?? order.number }) : tr(m.cancelTitle, { ticket: ticketText(order) })}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button size="touch" onClick={onClose} className="px-4" data-testid="void-keep">
            {tr(paid ? m.keepReceipt : m.keepOrder)}
          </Button>
          {isManager ? (
            <Button size="touch" variant="danger" icon={paid ? Undo2 : Ban} disabled={!ready} onClick={() => run()} className="px-4" data-testid="void-confirm">
              {paid ? tr(m.confirmRefund, { amount: money(total) }) : tr(m.confirmCancel)}
            </Button>
          ) : null}
        </div>
      }
    >
      <div className={cn('grid gap-x-6 gap-y-5', !isManager && 'md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]')} data-testid="void-order">
        <div className="flex min-w-0 flex-col gap-4">
          <OrderHeading order={order} tableLabel={tableLabel} />
          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
          {blockedByShift ? <NoShiftAlert /> : null}

          {paid ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-[15px] font-semibold text-ink">{tr(m.refundWhat)}</h3>
              <dl className="divide-y divide-line rounded-lg border border-line text-[15px]" data-testid="refund-breakdown">
                {tenders.cash > 0 ? <RefundRow label={tr(m.refundCash)} value={tenders.cash} /> : null}
                {tenders.card > 0 ? <RefundRow label={tr(m.refundCard)} value={tenders.card} /> : null}
                {tenders.delivery_app > 0 ? <RefundRow label={tr(m.refundApp)} value={tenders.delivery_app} /> : null}
                <RefundRow label={tr(m.refundTotal)} value={total} strong />
              </dl>
              <p className="text-[15px] leading-snug text-ink-2" data-testid="refund-channels">
                {[
                  tr(m.refundLedger),
                  ...(tenders.cash > 0 ? [tr(m.refundFromDrawer)] : []),
                  ...(tenders.card > 0 ? [tr(m.refundToCard)] : []),
                  ...(tenders.delivery_app > 0 ? [tr(m.refundToApp)] : []),
                ].join(' ')}
              </p>
            </section>
          ) : (
            <Alert tone="warn">{tr(m.cancelBody, { amount: money(total) })}</Alert>
          )}

          <ReasonPicker value={reason} onChange={changeReason} presets={paid ? REFUND_REASONS : CANCEL_REASONS} />

          {paid ? (
            <div className="flex flex-col gap-1">
              <Checkbox checked={restock} onChange={setRestock} label={<span className="text-base">{tr(m.restockOption)}</span>} />
              <p className="ms-7 text-[15px] leading-snug text-ink-2">{tr(m.restockHint)}</p>
            </div>
          ) : null}

          {isManager ? <ManagerNote /> : null}
        </div>

        {isManager ? null : <ManagerApproval onSubmit={run} ready={ready} waiting={tr(m.needReason)} />}
      </div>
    </Modal>
  );
}

function RefundRow({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 px-3 py-2', strong && 'bg-sunken/60')}>
      <dt className={strong ? 'font-semibold text-ink' : 'text-ink-2'}>{label}</dt>
      <dd>
        <Money value={value} tone="none" strong className={cn('text-ink', strong && 'text-lg')} />
      </dd>
    </div>
  );
}
