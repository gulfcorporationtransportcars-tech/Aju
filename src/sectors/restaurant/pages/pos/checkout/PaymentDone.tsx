/**
 * What the cashier sees once a bill is paid: the change to hand back in large type (per guest after an even
 * split), the tenders, the receipt number and the 80mm receipt itself. Print receipt opens the receipt in the
 * print preview; the next bill on the table (after a bill split) or a new order follows.
 *
 * `usePaymentDone` returns the title, body, footer and overlays so the dialog that took the payment keeps its own
 * window open and simply changes what it shows.
 */
import { useState, type ReactNode } from 'react';
import { CircleCheck, Plus, Printer, Undo2 } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { PaperFit, PrintPreview } from '@/core/print';
import { useVat } from '@/core/settings';
import { Alert, Button, cn, Money } from '@/core/ui';
import {
  findBranch,
  findOrder,
  orderTenders,
  ORDER_MODE_LABELS,
  orderTotals,
  PAYMENT_METHOD_LABELS,
  RESTAURANT_ROLES,
  tableStates,
  useRestaurantQuery,
} from '@/sectors/restaurant/data';
import { m } from './messages';
import { TENDER_ICON, ticketText } from './parts';
import { OrderPaper, paperName } from '@/sectors/restaurant/shared';
import { VoidOrderModal } from './VoidOrderModal';

export interface PaymentDoneOptions {
  /** Close the dialog: the till is ready for the next order. */
  onClose: () => void;
  /** Bring another open order into the cart (the next bill of the same table). */
  onShowOrder?: (orderId: string) => void;
}

export interface PaymentDoneView {
  title: string;
  body: ReactNode;
  footer: ReactNode;
  /** The print preview and the refund dialog — render them beside the dialog. */
  overlays: ReactNode;
}

export function usePaymentDone(orderId: string | null, { onClose, onShowOrder }: PaymentDoneOptions): PaymentDoneView | null {
  const { tr } = useI18n();
  const vat = useVat();
  const mayRefund = useHasRole(RESTAURANT_ROLES.payments);
  const order = useRestaurantQuery((data) => (orderId ? findOrder(data, orderId) : undefined), [orderId]);
  const branchId = order?.branchId;
  const branch = useRestaurantQuery((data) => (branchId ? findBranch(data, branchId) : undefined), [branchId]);
  const tables = useRestaurantQuery((data) => (branchId ? tableStates(data, branchId, vat) : []), [branchId, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);
  const [printing, setPrinting] = useState(false);
  const [refunding, setRefunding] = useState(false);

  if (!orderId || !order || !order.receiptNo) return null;

  const table = order.tableId ? tables.find((state) => state.table.id === order.tableId) : undefined;
  const nextBill = table?.orders[0];
  const tenders = orderTenders(order);
  const totals = orderTotals(order, vat);
  const refunded = !!order.refund;
  // After an even split: which guest gets which change.
  const guestChanges = order.payments.filter((payment) => payment.part && payment.method === 'cash' && (payment.change ?? 0) > 0);
  const paper = <OrderPaper order={order} kind="receipt" vat={vat} branch={branch} tableLabel={table?.table.label} />;

  const body = (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]" data-testid="checkout-done">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-good-soft text-good">
            <CircleCheck className="size-7" aria-hidden="true" />
          </span>
          <div className="min-w-0 leading-snug">
            <p className="text-[15px] text-ink-2">{tr(m.receiptNo)}</p>
            <p className="num text-xl font-semibold text-ink" data-testid="checkout-receipt-no">
              {order.receiptNo}
            </p>
          </div>
          <span className="ms-auto shrink-0 text-end leading-snug">
            <span className="block text-[15px] text-ink-2">{tr(m.ticket, { ticket: ticketText(order) })}</span>
            <span className="block text-[15px] font-medium text-ink">{tr(ORDER_MODE_LABELS[order.mode])}{table ? ` ${table.table.label}` : ''}</span>
          </span>
        </div>

        {refunded ? <Alert tone="warn">{tr(m.wasRefunded)}</Alert> : null}

        <div className={cn('rounded-xl border-2 px-4 py-4 text-center', tenders.change > 0 ? 'border-good/50 bg-good-soft' : 'border-line bg-sunken')}>
          <p className="text-lg font-medium text-ink-2">{tr(tenders.change > 0 ? m.changeDue : m.noChange)}</p>
          {tenders.change > 0 ? (
            <p className="mt-1 text-5xl leading-tight font-bold text-ink" data-testid="checkout-change">
              <Money value={tenders.change} tone="none" />
            </p>
          ) : null}
          {guestChanges.length > 0 ? (
            <ul className="mx-auto mt-3 flex max-w-xs flex-col gap-1 text-[15px]">
              {guestChanges.map((payment) => (
                <li key={payment.id} className="flex items-baseline justify-between gap-3">
                  <span className="text-ink-2">{tr(m.guestChange, { n: payment.part ?? 0 })}</span>
                  <Money value={payment.change ?? 0} strong tone="none" className="text-ink" />
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <section aria-label={tr(m.payments)}>
          <ul className="divide-y divide-line rounded-lg border border-line" data-testid="checkout-done-tenders">
            {order.payments.map((payment) => {
              const Icon = TENDER_ICON[payment.method];
              return (
                <li key={payment.id} className="flex items-center gap-3 px-3 py-2.5 text-[15px]">
                  <Icon className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="block font-medium text-ink">
                      {tr(PAYMENT_METHOD_LABELS[payment.method])}
                      {payment.part ? <span className="font-normal text-ink-2"> {tr(m.guestChange, { n: payment.part })}</span> : null}
                    </span>
                    {payment.reference ? <span className="num block text-ink-2">{payment.reference}</span> : null}
                    {payment.tendered !== undefined && payment.tendered !== payment.amount ? (
                      <span className="block text-ink-2">
                        {tr(m.tendered)} <Money value={payment.tendered} plain tone="none" />
                      </span>
                    ) : null}
                  </span>
                  <Money value={payment.amount} strong tone="none" className="shrink-0 text-ink" />
                </li>
              );
            })}
            <li className="flex items-baseline justify-between gap-3 bg-sunken/60 px-3 py-2.5">
              <span className="text-base font-semibold text-ink">{tr(m.total)}</span>
              <Money value={totals.total} strong tone="none" className="text-lg text-ink" />
            </li>
          </ul>
        </section>
      </div>

      <aside aria-label={tr(m.receiptPreview)} className="hidden min-w-0 rounded-xl bg-sunken p-3 sm:block md:max-h-[30rem] md:overflow-y-auto" data-testid="checkout-receipt-preview">
        <PaperFit>{paper}</PaperFit>
      </aside>
    </div>
  );

  const footer = (
    <div className="flex w-full flex-wrap items-center gap-2">
      {mayRefund && !refunded ? (
        <Button size="touch" variant="ghost" icon={Undo2} onClick={() => setRefunding(true)} className="px-3 text-bad not-disabled:hover:text-bad" data-testid="checkout-refund">
          {tr(m.refundReceipt)}
        </Button>
      ) : null}
      <span className="hidden flex-1 sm:block" />
      <Button size="touch" icon={Printer} onClick={() => setPrinting(true)} className="flex-1 px-4 sm:flex-none" data-testid="checkout-print-receipt">
        {tr(m.printReceipt)}
      </Button>
      {nextBill && onShowOrder ? (
        <Button
          size="touch"
          variant="primary"
          onClick={() => {
            onShowOrder(nextBill.id);
            onClose();
          }}
          className="flex-1 px-4 sm:flex-none"
          data-testid="checkout-next-bill"
        >
          {tr(m.nextBill, { label: table?.table.label ?? '' })}
        </Button>
      ) : (
        <Button size="touch" variant="primary" icon={Plus} onClick={onClose} className="flex-1 px-4 sm:flex-none" data-testid="checkout-new-order">
          {tr(m.newOrder)}
        </Button>
      )}
    </div>
  );

  const overlays = (
    <>
      <PrintPreview open={printing} onClose={() => setPrinting(false)} title={tr(m.receiptTitle, { number: order.receiptNo })} paper="receipt80" fileName={paperName(order, 'receipt')}>
        {paper}
      </PrintPreview>
      {refunding ? <VoidOrderModal orderId={order.id} open={refunding} onClose={() => setRefunding(false)} /> : null}
    </>
  );

  return { title: tr(m.paidTitle), body, footer, overlays };
}
