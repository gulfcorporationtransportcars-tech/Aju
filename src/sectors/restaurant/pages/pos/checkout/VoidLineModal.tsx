/**
 * Void one line of an open order. A line already sent to the kitchen needs a reason and manager approval (a PIN
 * unless a manager is signed in); it stays on the order struck through, comes off the bill and shows as
 * cancelled on the kitchen display. A line not sent yet is simply removed.
 */
import { useState } from 'react';
import { Ban, MessageSquareText } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Badge, Button, cn, Modal, Money, useToast } from '@/core/ui';
import {
  errorMessage,
  findOrder,
  findTable,
  lineAmount,
  LINE_STATUS_LABELS,
  useRestaurantQuery,
  voidLine,
  type OrderLine,
  type VoidLineError,
} from '@/sectors/restaurant/data';
import { LINE_LOOK } from '../components/bits';
import { modifierSummary } from '../lib';
import { m } from './messages';
import { ManagerApproval, ManagerNote, OrderHeading, ReasonPicker, useIsManager } from './parts';
import type { VoidLineDialogProps } from './types';

const REASONS = [m.reasonKeyedWrong, m.reasonChangedMind, m.reasonQuality, m.reasonTooLong, m.reasonRanOut] as const;

export function VoidLineModal({ orderId, lineId, open, onClose }: VoidLineDialogProps) {
  const { tr, L, lang, amount, money } = useI18n();
  const toast = useToast();
  const isManager = useIsManager();
  const order = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const tableLabel = useRestaurantQuery((data) => findTable(data, order?.tableId, order?.branchId)?.label, [order?.tableId, order?.branchId]);
  const liveLine = order?.lines.find((line) => line.id === lineId);
  // The line as it was when the void went through: the dialog keeps showing it while it closes.
  const [voided, setVoided] = useState<OrderLine | null>(null);
  const [reason, setReason] = useState('');
  const [refusal, setRefusal] = useState<VoidLineError | null>(null);
  const line = voided ?? liveLine;

  if (!order || !line || order.status !== 'open' || line.status === 'void') {
    const code: VoidLineError = !order ? 'order_not_found' : order.status !== 'open' ? 'order_not_open' : !line ? 'line_not_found' : 'line_already_void';
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.voidLineTitle)}
        size="md"
        footer={
          <Button size="touch" variant="primary" onClick={onClose}>
            {tr(common.close)}
          </Button>
        }
      >
        <Alert tone="warn">{tr(errorMessage(code))}</Alert>
      </Modal>
    );
  }

  const needsApproval = line.status !== 'draft';
  const made = line.status === 'ready' || line.status === 'served';
  const ready = !needsApproval || reason.trim() !== '';
  const look = LINE_LOOK[line.status];
  const modifiers = modifierSummary(line, lang, amount);

  /** Void the line. Returns the refusal, or `null` when it went through. */
  const run = (managerPin?: string): VoidLineError | null => {
    const result = voidLine(order.id, line.id, { reason, ...(managerPin ? { managerPin } : {}) });
    if (!result.ok) {
      if (result.error !== 'invalid_pin' && result.error !== 'pin_locked') setRefusal(result.error);
      return result.error;
    }
    setVoided(line);
    toast.success(tr(m.lineVoided, { name: L(line) }));
    onClose();
    return null;
  };

  const withPin = needsApproval && !isManager;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={withPin ? 'xl' : 'lg'}
      title={tr(m.voidLineTitle)}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button size="touch" onClick={onClose} className="px-4" data-testid="void-keep">
            {tr(m.keepItem)}
          </Button>
          {withPin ? null : (
            <Button size="touch" variant="danger" icon={Ban} disabled={!ready} onClick={() => run()} className="px-4" data-testid="void-confirm">
              {tr(m.voidItem)}
            </Button>
          )}
        </div>
      }
    >
      <div className={cn('grid gap-x-6 gap-y-5', withPin && 'md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]')} data-testid="void-line">
        <div className="flex min-w-0 flex-col gap-4">
          <OrderHeading order={order} tableLabel={tableLabel} />
          <div className="flex items-start gap-3 rounded-lg border border-line px-3 py-2.5" data-testid="void-line-item">
            <span className="num mt-px grid h-8 min-w-10 shrink-0 place-items-center rounded-md border border-line px-1 text-base font-bold text-ink">{line.qty}×</span>
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block text-base font-semibold text-ink">
                {L(line)}
                {line.size ? <span className="font-normal text-ink-2"> ({L(line.size)})</span> : null}
              </span>
              {modifiers ? <span className="block text-[15px] text-ink-2">{modifiers}</span> : null}
              {line.note ? (
                <span className="mt-0.5 flex items-start gap-1 text-[15px] font-medium text-warn">
                  <MessageSquareText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">{line.note}</span>
                </span>
              ) : null}
              <span className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <Badge tone={look.tone} icon={look.icon}>
                  {tr(LINE_STATUS_LABELS[line.status])}
                </Badge>
                <Money value={lineAmount(line)} strong tone="none" className="text-base text-ink" />
              </span>
            </span>
          </div>

          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
          <Alert tone="warn">{tr(m.voidLineBody, { amount: money(lineAmount(line)) })}</Alert>
          {made ? <Alert tone="info">{tr(m.voidLineMade)}</Alert> : null}

          {needsApproval ? (
            <ReasonPicker
              value={reason}
              onChange={(value) => {
                setReason(value);
                setRefusal(null);
              }}
              presets={REASONS}
            />
          ) : null}
          {needsApproval && isManager ? <ManagerNote /> : null}
        </div>

        {withPin ? <ManagerApproval onSubmit={run} ready={ready} waiting={tr(m.needReason)} /> : null}
      </div>
    </Modal>
  );
}
