/**
 * Void an order from the register. `voidOrder` has three cases, told apart by `orderNeedsVoidApproval`:
 *  - an open order nothing of which reached the kitchen is simply discarded (a confirmation, no approval);
 *  - an open order with fired lines is cancelled with a reason and manager approval;
 *  - a paid order is refunded out of the open shift with a reason and manager approval, with the option of
 *    returning the items to stock.
 * A signed-in manager approves directly; anyone else needs a manager's PIN (locked for a minute after five
 * wrong attempts — the pad then shows the countdown).
 */
import { useEffect, useRef, useState } from 'react';
import { Ban, ShieldCheck, Undo2 } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n, type Msg } from '@/core/i18n';
import { useVat } from '@/core/settings';
import { Alert, Button, Checkbox, cn, ConfirmDialog, Field, Input, KeyValue, LinkButton, Modal, Money, useToast } from '@/core/ui';
import {
  RESTAURANT_ROLES,
  currentShift,
  errorMessage,
  orderNeedsVoidApproval,
  orderTenders,
  orderTotals,
  rc,
  useRestaurantQuery,
  voidOrder,
  type Order,
  type VoidOrderError,
} from '@/sectors/restaurant/data';
import { m } from '../messages';
import { ApprovalPin, SectionTitle } from './common';

const REFUND_REASONS: readonly Msg[] = [m.reasonWrongOrder, m.reasonComplaint, m.reasonDouble, m.reasonQuality];
const CANCEL_REASONS: readonly Msg[] = [m.reasonLeft, m.reasonKeying, m.reasonWrongOrder];

export interface VoidOrderDialogProps {
  /** The order to void, or `null` when the dialog is closed. */
  order: Order | null;
  /** Where a shift is opened (a refund is paid out of the open shift). */
  shiftPath: string;
  onClose: () => void;
  /** A receipt was refunded: the caller may offer the refund note. */
  onRefunded?: (order: Order) => void;
}

export function VoidOrderDialog({ order: current, shiftPath, onClose, onRefunded }: VoidOrderDialogProps) {
  const { tr, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const isManager = useHasRole(RESTAURANT_ROLES.approve);
  // The dialog keeps showing the order while it fades out.
  const last = useRef(current);
  if (current) last.current = current;
  const order = current ?? last.current;

  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(false);
  const [refusal, setRefusal] = useState<VoidOrderError | null>(null);
  const openId = current?.id ?? null;
  useEffect(() => {
    if (!openId) return;
    setReason('');
    setRestock(false);
    setRefusal(null);
  }, [openId]);

  const branchId = order?.branchId;
  const hasShift = useRestaurantQuery((data) => !!currentShift(data, branchId ?? data.activeBranchId), [branchId]);

  if (!order) return null;

  const paid = order.status === 'paid';
  const needsApproval = orderNeedsVoidApproval(order);
  const open = current !== null && current.status !== 'void';
  const total = orderTotals(order, vat).total;
  const tenders = orderTenders(order);
  const reasonReady = reason.trim() !== '';
  const blockedByShift = paid && !hasShift;

  /** Void the order. Returns the refusal, or `null` when it went through. */
  const run = (managerPin?: string): VoidOrderError | null => {
    const result = voidOrder(order.id, { reason, managerPin, restock: paid ? restock : undefined });
    if (!result.ok) {
      if (result.error !== 'invalid_pin' && result.error !== 'pin_locked') setRefusal(result.error);
      return result.error;
    }
    const number = paid ? (order.receiptNo ?? order.number) : order.number;
    toast.success(tr(paid ? m.orderRefunded : needsApproval ? m.orderCancelled : m.orderDiscarded, { number }));
    onClose();
    if (paid) onRefunded?.(result.value);
    return null;
  };

  if (!needsApproval) {
    return (
      <ConfirmDialog
        open={open}
        tone="danger"
        title={tr(m.discardTitle, { number: order.number })}
        message={refusal ? tr(errorMessage(refusal)) : tr(m.discardBody)}
        confirmLabel={tr(m.discardOrder)}
        cancelLabel={tr(m.keepOrder)}
        onConfirm={() => run()}
        onCancel={onClose}
      />
    );
  }

  const reasons = paid ? REFUND_REASONS : CANCEL_REASONS;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={isManager ? 'lg' : 'xl'}
      title={paid ? tr(m.refundTitle, { number: order.receiptNo ?? order.number }) : tr(m.cancelTitle, { number: order.number })}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            {tr(paid ? m.keepReceipt : m.keepOrder)}
          </Button>
          {isManager ? (
            <Button size="lg" variant="danger" icon={paid ? Undo2 : Ban} disabled={!reasonReady || blockedByShift} onClick={() => run()} data-testid="void-confirm">
              {paid ? tr(m.confirmRefund, { amount: money(total) }) : tr(m.confirmCancel)}
            </Button>
          ) : null}
        </>
      }
    >
      <div className={cn('grid gap-x-8 gap-y-5', !isManager && 'md:grid-cols-[minmax(0,1fr)_18rem]')}>
        <div className="flex min-w-0 flex-col gap-4">
          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
          {blockedByShift ? (
            <Alert
              tone="warn"
              title={tr(m.openShiftFirst)}
              action={
                <LinkButton to={shiftPath} size="lg">
                  {tr(m.goToShift)}
                </LinkButton>
              }
            >
              {tr(m.openShiftFirstBody)}
            </Alert>
          ) : null}

          {paid ? (
            <section>
              <SectionTitle className="mb-1">{tr(m.refundWhat)}</SectionTitle>
              <KeyValue
                columns={1}
                dense
                items={[
                  ...(tenders.cash > 0 ? [{ label: tr(m.refundCashBack), value: <Money value={tenders.cash} tone="none" strong /> }] : []),
                  ...(tenders.card > 0 ? [{ label: tr(m.refundCardBack), value: <Money value={tenders.card} tone="none" strong /> }] : []),
                  ...(tenders.delivery_app > 0 ? [{ label: tr(m.refundAppBack), value: <Money value={tenders.delivery_app} tone="none" strong /> }] : []),
                  { label: tr(m.refundTotal), value: <Money value={total} tone="none" strong /> },
                ]}
              />
              <p className="mt-2 text-[13px] text-ink-2">{tr(m.refundLedgerNote)}</p>
            </section>
          ) : (
            <Alert tone="warn">{tr(m.cancelWhat, { amount: money(total) })}</Alert>
          )}

          <Field label={tr(rc.reason)} required>
            <Input
              inputSize="lg"
              value={reason}
              maxLength={160}
              placeholder={tr(m.reasonFreeText)}
              onChange={(event) => {
                setReason(event.target.value);
                setRefusal(null);
              }}
              name="void-reason"
            />
          </Field>
          <div role="group" aria-label={tr(m.quickReasons)} className="-mt-1 flex flex-wrap gap-2">
            {reasons.map((option) => {
              const text = tr(option);
              return (
                <Button
                  key={option.en}
                  size="lg"
                  variant={reason === text ? 'outline' : 'secondary'}
                  aria-pressed={reason === text}
                  className="px-3.5"
                  onClick={() => {
                    setReason(text);
                    setRefusal(null);
                  }}
                >
                  {text}
                </Button>
              );
            })}
          </div>

          {paid ? (
            <div>
              <Checkbox checked={restock} onChange={setRestock} label={tr(m.restockOption)} />
              <p className="ms-7 mt-1 text-[13px] text-ink-2">{tr(m.restockHint)}</p>
            </div>
          ) : null}

          {isManager ? (
            <Alert tone="info" icon={ShieldCheck}>
              {tr(m.approveAsManager)}
            </Alert>
          ) : null}
        </div>

        {isManager ? null : (
          <section className="flex min-w-0 flex-col gap-3" aria-label={tr(rc.managerApproval)}>
            <SectionTitle>{tr(rc.managerApproval)}</SectionTitle>
            <p className="text-sm text-ink-2">{reasonReady ? tr(m.askManagerPin) : tr(m.needReasonFirst)}</p>
            <ApprovalPin onSubmit={run} disabled={!reasonReady || blockedByShift} />
          </section>
        )}
      </div>
    </Modal>
  );
}
