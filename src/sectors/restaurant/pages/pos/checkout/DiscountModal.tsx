/**
 * Bill discount: a percentage or an amount off, a reason (chips or free text) and manager approval — a signed-in
 * manager applies it directly, a cashier or a waiter gets a manager's PIN on the pad. The new total is shown
 * before it is applied; an existing discount is shown with its approver and can be removed.
 */
import { useState } from 'react';
import { BadgePercent, Percent, Trash2 } from 'lucide-react';
import { findUser } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import { Alert, Button, cn, Field, Modal, Money, MoneyInput, NumberInput, SegmentedControl, useToast } from '@/core/ui';
import {
  applyDiscount,
  computeOrderTotals,
  DISCOUNT_KIND_LABELS,
  errorMessage,
  findOrder,
  findTable,
  orderTotals,
  removeDiscount,
  useRestaurantQuery,
  type DiscountError,
  type DiscountKind,
  type Order,
  type RemoveDiscountError,
} from '@/sectors/restaurant/data';
import { checkDiscount, discountedTotals } from './lib';
import { m } from './messages';
import { ManagerApproval, ManagerNote, OrderHeading, pctText, ReasonPicker, ticketText, useIsManager } from './parts';
import type { CheckoutDialogProps } from './types';

const PERCENTS = [5, 10, 15, 20, 25, 50, 100] as const;
const REASONS = [m.reasonStaff, m.reasonLoyalty, m.reasonComplaint, m.reasonManagerGuest, m.reasonPromotion] as const;

export function DiscountModal({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const isManager = useIsManager();
  const live = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const tableLabel = useRestaurantQuery((data) => findTable(data, live?.tableId, live?.branchId)?.label, [live?.tableId, live?.branchId]);
  // The bill as it was when the change went through: the dialog keeps showing it while it closes.
  const [settled, setSettled] = useState<Order | null>(null);
  const order = settled ?? live;
  const existing = order?.discount;

  const [kind, setKind] = useState<DiscountKind>(existing?.kind ?? 'percent');
  const [percent, setPercent] = useState<number | null>(existing?.kind === 'percent' ? existing.value : null);
  const [amountOff, setAmountOff] = useState<Baisa | null>(existing?.kind === 'amount' ? existing.value : null);
  const [amountUnreadable, setAmountUnreadable] = useState(false);
  const [reason, setReason] = useState('');
  const [refusal, setRefusal] = useState<DiscountError | RemoveDiscountError | null>(null);

  if (!order || order.status !== 'open') {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.applyDiscount)}
        size="md"
        footer={
          <Button size="touch" variant="primary" onClick={onClose}>
            {tr(common.close)}
          </Button>
        }
      >
        <Alert tone="warn">{tr(errorMessage(order ? 'order_not_open' : 'order_not_found'))}</Alert>
      </Modal>
    );
  }

  const base = computeOrderTotals(order.lines, null, vat);
  const current = orderTotals(order, vat);
  const value = kind === 'percent' ? percent : amountOff;
  const check = kind === 'amount' && amountUnreadable ? 'invalid_discount' : checkDiscount(kind, value, base.gross);
  const preview = check === 'ok' && value !== null ? discountedTotals(order, kind, value, vat) : null;
  const ready = check === 'ok' && reason.trim() !== '' && base.itemCount > 0;
  const approver = existing ? findUser(existing.approvedBy) : undefined;

  const valueError =
    check === 'invalid_discount'
      ? tr(kind === 'percent' ? m.enterPercent : errorMessage('invalid_discount'))
      : check === 'discount_exceeds_subtotal'
        ? tr(errorMessage('discount_exceeds_subtotal'))
        : null;

  /** Apply the discount. Returns the refusal, or `null` when it went through. */
  const run = (managerPin?: string): DiscountError | null => {
    if (value === null) return 'invalid_discount';
    const result = applyDiscount(order.id, { kind, value, reason, ...(managerPin ? { managerPin } : {}) });
    if (!result.ok) {
      if (result.error !== 'invalid_pin' && result.error !== 'pin_locked') setRefusal(result.error);
      return result.error;
    }
    setSettled(order);
    const by = result.value.discount ? findUser(result.value.discount.approvedBy) : undefined;
    toast.success(tr(m.discountApplied), by ? { description: tr(m.approvedBy, { name: L(by) }) } : undefined);
    onClose();
    return null;
  };

  const remove = () => {
    const result = removeDiscount(order.id);
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    setSettled(order);
    toast.success(tr(m.discountRemoved));
    onClose();
  };

  const changeReason = (next: string) => {
    setReason(next);
    setRefusal(null);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={isManager ? 'lg' : 'xl'}
      title={tr(m.discountTitle, { ticket: ticketText(order) })}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button size="touch" onClick={onClose} className="px-4">
            {tr(common.cancel)}
          </Button>
          {isManager ? (
            <Button size="touch" variant="primary" icon={BadgePercent} disabled={!ready} onClick={() => run()} className="px-4" data-testid="discount-apply">
              {tr(m.applyDiscount)}
            </Button>
          ) : null}
        </div>
      }
    >
      <div className={cn('grid gap-x-6 gap-y-5', !isManager && 'md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]')} data-testid="discount">
        <div className="flex min-w-0 flex-col gap-4">
          <OrderHeading order={order} tableLabel={tableLabel} />
          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

          {existing ? (
            <section className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-accent-soft/50 px-3 py-2.5" data-testid="discount-current">
              <div className="min-w-0 flex-1 basis-56 leading-snug">
                <p className="text-[15px] font-semibold text-ink">{tr(m.currentDiscount)}</p>
                <p className="text-[15px] text-ink">
                  {existing.kind === 'percent' ? <span className="num font-semibold">{pctText(existing.value)}</span> : null}{' '}
                  <Money value={-current.discountGross} tone="none" className="font-semibold" />
                </p>
                <p className="text-[15px] text-ink-2">{approver ? tr(m.reasonApproved, { reason: existing.reason, name: L(approver) }) : existing.reason}</p>
                <p className="text-[15px] text-ink-2">{tr(m.replaceDiscount)}</p>
              </div>
              <Button size="touch" variant="secondary" icon={Trash2} onClick={remove} className="px-4 text-bad not-disabled:hover:text-bad" data-testid="discount-remove">
                {tr(m.removeDiscount)}
              </Button>
            </section>
          ) : null}

          <SegmentedControl
            size="touch"
            block
            label={tr(m.discountKind)}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setRefusal(null);
            }}
            options={[
              { value: 'percent', label: tr(DISCOUNT_KIND_LABELS.percent), icon: Percent, testId: 'discount-kind-percent' },
              { value: 'amount', label: tr(DISCOUNT_KIND_LABELS.amount), icon: BadgePercent, testId: 'discount-kind-amount' },
            ]}
          />

          {kind === 'percent' ? (
            <div role="group" aria-label={tr(m.quickPercents)} className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {PERCENTS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  aria-pressed={percent === pct}
                  onClick={() => {
                    setPercent(pct);
                    setRefusal(null);
                  }}
                  data-testid={`discount-pct-${pct}`}
                  className={cn(
                    'num h-14 rounded-xl border-2 text-lg font-semibold transition-colors',
                    percent === pct ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink hover:border-line-strong active:bg-sunken',
                  )}
                >
                  {pct}%
                </button>
              ))}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            {kind === 'percent' ? (
              <Field label={tr(m.percentValue)} error={valueError ?? undefined}>
                <NumberInput inputSize="touch" value={percent} onChange={setPercent} min={0} max={100} decimals={2} suffix="%" name="discount-percent" />
              </Field>
            ) : (
              <Field label={tr(m.amountValue)} hint={tr(m.amountHint, { amount: money(base.gross) })} error={valueError ?? undefined}>
                <MoneyInput inputSize="touch" value={amountOff} onChange={setAmountOff} onUnreadableChange={setAmountUnreadable} name="discount-amount" />
              </Field>
            )}
            <dl className="flex flex-col justify-center gap-0.5 self-end rounded-lg border border-line bg-sunken/60 px-3 py-2 text-[15px]" data-testid="discount-preview">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-2">{tr(m.bill)}</dt>
                <dd className="text-ink">
                  <Money value={base.total} plain tone="none" />
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                {/* Taken off the bill the guest pays (VAT included); the cart and the receipt list it net of VAT. */}
                <dt className="text-ink-2">{tr(base.vat > 0 ? m.discountRowInclVat : m.discountRow)}</dt>
                <dd className="text-ink">{preview ? <Money value={preview.total - base.total} plain /> : <span className="text-ink-3">—</span>}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="font-semibold text-ink">{tr(m.newTotal)}</dt>
                <dd className="text-lg font-bold text-ink" data-testid="discount-new-total">
                  {preview ? <Money value={preview.total} plain tone="none" /> : <span className="text-ink-3">—</span>}
                </dd>
              </div>
            </dl>
          </div>

          <ReasonPicker value={reason} onChange={changeReason} presets={REASONS} />

          {isManager ? <ManagerNote /> : null}
        </div>

        {isManager ? null : <ManagerApproval onSubmit={run} ready={ready} waiting={tr(m.needDiscount)} />}
      </div>
    </Modal>
  );
}
