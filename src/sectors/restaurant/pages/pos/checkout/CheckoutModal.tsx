/**
 * Pay: the bill and its total, quick OMR cash buttons and a keypad for the cash handed over, the change to the
 * baisa, card / POS terminal and delivery-app settlement, and split tender (several payments with a running
 * paid / remaining panel). "Complete payment" is enabled once the total is covered; then the dialog shows the
 * change in large type and the 80mm receipt.
 */
import { useState } from 'react';
import { CircleCheck, Plus, Trash2 } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import { Alert, Button, cn, IconButton, Modal, Money, useToast } from '@/core/ui';
import {
  applyTenders,
  currentShift,
  errorMessage,
  findOrder,
  findTable,
  orderTotals,
  PAYMENT_METHOD_LABELS,
  payOrder,
  RESTAURANT_ROLES,
  useRestaurantQuery,
  type PayError,
  type PaymentInput,
  type PaymentMethod,
} from '@/sectors/restaurant/data';
import { countLabel, ITEM_FORMS } from '../lib';
import { amountText, previewTenders, readAmount, tenderMethods } from './lib';
import { m } from './messages';
import { BillTotals, NoShiftAlert, OrderHeading, PAID_TOAST_ID, TENDER_ICON, ticketText } from './parts';
import { usePaymentDone } from './PaymentDone';
import { TenderEntry, type TenderMessage } from './TenderEntry';
import type { CheckoutDialogProps } from './types';

export function CheckoutModal({ orderId, open, onClose, onShowOrder }: CheckoutDialogProps) {
  const { tr, lang, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const mayPay = useHasRole(RESTAURANT_ROLES.payments);
  const order = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const branchId = order?.branchId;
  const hasShift = useRestaurantQuery((data) => !!currentShift(data, branchId ?? data.activeBranchId), [branchId]);
  const appSettled = useRestaurantQuery(
    (data) => order?.mode === 'delivery' && data.deliveryChannels.some((channel) => channel.id === order.channel && channel.settlement === 'app'),
    [order?.mode, order?.channel],
  );
  const tableLabel = useRestaurantQuery((data) => findTable(data, order?.tableId, branchId)?.label, [order?.tableId, branchId]);

  const totals = order ? orderTotals(order, vat) : null;
  const total: Baisa = totals?.total ?? 0;
  const methods = tenderMethods(appSettled);

  const [paidId, setPaidId] = useState<string | null>(null);
  const [added, setAdded] = useState<PaymentInput[]>([]);
  // An app-settled delivery order is paid by the app: its tender comes ready with the amount and the app's order number.
  const [method, setMethod] = useState<PaymentMethod>(() => (appSettled ? 'delivery_app' : 'cash'));
  const [text, setText] = useState(() => (appSettled && total > 0 ? amountText(total) : ''));
  const [reference, setReference] = useState(() => (appSettled ? (order?.externalRef ?? '') : ''));
  const [failure, setFailure] = useState<PayError | null>(null);

  const done = usePaymentDone(paidId, { onClose, onShowOrder });

  if (done) {
    return (
      <>
        <Modal open={open} onClose={onClose} title={done.title} size="xl" footer={done.footer}>
          {done.body}
        </Modal>
        {done.overlays}
      </>
    );
  }

  const title = order ? tr(m.checkoutOf, { ticket: ticketText(order) }) : tr(m.checkoutTitle);

  if (!order || order.status !== 'open') {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={title}
        size="md"
        footer={
          <Button size="touch" variant="primary" onClick={onClose}>
            {tr(common.close)}
          </Button>
        }
      >
        <Alert tone="warn">{tr(m.orderGone)}</Alert>
      </Modal>
    );
  }

  /* ----------------------------- the tender keyed ---------------------------- */

  const reading = readAmount(text);
  const trimmedRef = reference.trim();
  const pending: PaymentInput | null =
    reading.kind === 'amount' ? { method, amount: reading.value, ...(method !== 'cash' && trimmedRef ? { reference: trimmedRef } : {}) } : null;
  const preview = previewTenders(total, added, pending);
  const shown = preview.next ?? preview.base;
  const covered = preview.base.balance === 0;
  const toSend = pending && !covered ? [...added, pending] : added;
  const summary = applyTenders(total, toSend);
  // Once the added payments cover the bill, whatever is left in the (now inert) amount field no longer counts.
  const canComplete = mayPay && hasShift && (covered || reading.kind !== 'invalid') && summary.ok && summary.value.balance === 0;
  const canAdd = !!pending && !!preview.next && preview.next.balance > 0;
  const drafts = order.lines.filter((line) => line.status === 'draft').reduce((sum, line) => sum + line.qty, 0);

  let message: TenderMessage | null = null;
  if (!hasShift && mayPay) message = { tone: 'bad', text: tr(errorMessage('no_open_shift')) };
  else if (total === 0) message = { tone: 'info', text: tr(m.nothingToPay) };
  else if (covered) message = { tone: 'good', text: tr(m.billCovered) };
  else if (reading.kind === 'invalid') message = { tone: 'bad', text: tr(common.invalidAmount) };
  else if (preview.error) message = { tone: 'bad', text: tr(errorMessage(preview.error)) };
  else if (preview.next && preview.next.balance > 0) message = { tone: 'info', text: tr(m.stillToPay, { amount: money(preview.next.balance) }) };
  else if (preview.next) message = { tone: 'good', text: preview.next.change > 0 ? tr(m.changeIs, { amount: money(preview.next.change) }) : tr(m.billCovered) };
  else if (method === 'cash') message = { tone: 'info', text: tr(m.keyCash) };

  const changeMethod = (next: PaymentMethod) => {
    setMethod(next);
    setFailure(null);
    if (next === 'cash') {
      setText('');
      setReference('');
    } else {
      setText(preview.base.balance > 0 ? amountText(preview.base.balance) : '');
      setReference(next === 'delivery_app' ? (order.externalRef ?? '') : '');
    }
  };

  const changeText = (next: string) => {
    setText(next);
    setFailure(null);
  };

  const addPayment = () => {
    if (!canAdd || !pending || !preview.next) return;
    setAdded([...added, pending]);
    setFailure(null);
    setReference('');
    // A card or the app takes the rest; cash waits for the next amount handed over.
    setText(method === 'cash' ? '' : amountText(preview.next.balance));
  };

  const removePayment = (index: number) => {
    setAdded(added.filter((_, at) => at !== index));
    setFailure(null);
  };

  const complete = () => {
    if (!canComplete) return;
    const result = payOrder(order.id, toSend);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.paidToast), { id: PAID_TOAST_ID, description: tr(m.paidToastBody, { receipt: result.value.receiptNo ?? '' }) });
    setPaidId(result.value.id);
  };

  const submit = () => {
    if (canComplete) complete();
    else if (canAdd) addPayment();
  };

  const appliedPayments = preview.base.payments;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="xl"
      footer={
        <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 sm:flex sm:justify-end">
          <Button size="touch" onClick={onClose} className="px-4" data-testid="checkout-cancel">
            {tr(common.cancel)}
          </Button>
          <Button size="touch" variant="primary" icon={CircleCheck} disabled={!canComplete} onClick={complete} className="px-5" data-testid="checkout-complete">
            <span className="flex items-baseline gap-2">
              <span>{tr(m.completePayment)}</span>
              <Money value={total} tone="none" className="font-semibold max-sm:hidden" />
            </span>
          </Button>
        </div>
      }
    >
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" data-testid="checkout">
        <div className="flex min-w-0 flex-col gap-4">
          <OrderHeading order={order} tableLabel={tableLabel} />
          {!hasShift ? <NoShiftAlert /> : null}
          {failure && failure !== 'no_open_shift' ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
          {drafts > 0 ? (
            <Alert tone="info">
              {drafts === 1 ? tr(m.unsentWithPaymentOne) : drafts === 2 ? tr(m.unsentWithPaymentTwo) : tr(m.unsentWithPayment, { count: countLabel(drafts, ITEM_FORMS, lang) })}
            </Alert>
          ) : null}
          <BillTotals totals={totals!} discount={order.discount} />

          <dl className="grid grid-cols-3 gap-2" data-testid="checkout-progress">
            <Figure label={tr(m.paid)} value={shown.paid} testId="checkout-paid" />
            <Figure label={tr(m.remaining)} value={shown.balance} tone={shown.balance > 0 ? 'warn' : 'good'} testId="checkout-remaining" />
            <Figure label={tr(m.changeDue)} value={shown.change} tone={shown.change > 0 ? 'good' : 'plain'} testId="checkout-change-live" />
          </dl>

          {added.length === 0 && total > 0 ? <p className="text-[15px] leading-snug text-ink-2">{tr(m.splitTenderHint)}</p> : null}
          {added.length > 0 ? (
            <section aria-label={tr(m.payments)}>
              <h3 className="mb-1.5 text-[15px] font-semibold text-ink">{tr(m.payments)}</h3>
              <ul className="divide-y divide-line rounded-lg border border-line" data-testid="checkout-payments">
                {added.map((tender, index) => {
                  const Icon = TENDER_ICON[tender.method];
                  const applied = appliedPayments[index];
                  const label = tr(PAYMENT_METHOD_LABELS[tender.method]);
                  return (
                    <li key={index} className="flex items-center gap-3 py-1 ps-3 pe-1">
                      <Icon className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                      <span className="min-w-0 flex-1 leading-snug">
                        <span className="block text-[15px] font-medium text-ink">{label}</span>
                        {tender.reference ? <span className="num block truncate text-[15px] text-ink-2">{tender.reference}</span> : null}
                      </span>
                      <span className="flex shrink-0 flex-col items-end leading-snug">
                        <Money value={tender.amount} strong tone="none" className="text-base text-ink" />
                        {applied?.change ? (
                          <span className="text-[15px] text-ink-2">
                            {tr(m.changeDue)} <Money value={applied.change} plain tone="none" />
                          </span>
                        ) : null}
                      </span>
                      <IconButton
                        icon={Trash2}
                        size="lg"
                        label={tr(m.removePayment, { method: label, amount: money(tender.amount) })}
                        onClick={() => removePayment(index)}
                        className="size-12 text-bad not-disabled:hover:text-bad"
                        data-testid="checkout-remove-payment"
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <TenderEntry
            methods={methods}
            method={method}
            onMethod={changeMethod}
            text={covered ? '' : text}
            onText={changeText}
            reference={reference}
            onReference={setReference}
            due={preview.base.balance}
            message={message}
            onSubmit={submit}
            disabled={covered || total === 0 || !mayPay}
            testId="checkout"
          />
          <Button size="touch" icon={Plus} block disabled={!canAdd} onClick={addPayment} data-testid="checkout-add-payment">
            {tr(m.addPayment)}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Figure({ label, value, tone = 'plain', testId }: { label: string; value: Baisa; tone?: 'plain' | 'warn' | 'good'; testId: string }) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-lg border px-2.5 py-2',
        tone === 'warn' && 'border-warn/40 bg-warn-soft',
        tone === 'good' && 'border-good/40 bg-good-soft',
        tone === 'plain' && 'border-line bg-sunken/60',
      )}
    >
      <dt className="truncate text-[15px] text-ink-2">{label}</dt>
      <dd className="truncate text-xl font-bold text-ink" data-testid={testId}>
        <Money value={value} plain tone="none" />
      </dd>
    </div>
  );
}
