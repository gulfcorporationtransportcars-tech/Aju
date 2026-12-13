/**
 * The 80mm paper of the till: the receipt of a paid order (a simplified tax invoice with C.R. and TIN, tenders,
 * change and a QR of the receipt number) and the pro-forma bill printed before payment. Both take everything as
 * props — no context, no store — so they can go into `PrintPreview`, `PaperFit` or `printNow` alike.
 */
import type { ReactNode } from 'react';
import { findUser } from '@/core/auth';
import { translate } from '@/core/i18n';
import { Bi, ThermalReceipt, type BiText, type ThermalMeta } from '@/core/print';
import type { ISODateTime } from '@/core/types';
import {
  DELIVERY_CHANNEL_LABELS,
  ORDER_MODE_LABELS,
  PAYMENT_METHOD_LABELS,
  orderTenders,
  orderTotals,
  rc,
  receiptLines,
  type BranchConfig,
  type Order,
  type OrderPayment,
  type VatMode,
} from '@/sectors/restaurant/data';
import { m } from './messages';

export type PaperKind = 'receipt' | 'bill';

/** A person's name in both languages as printed; the employee id when they are no longer on the staff list. */
export function staffOnPaper(employeeId: string | undefined): BiText | undefined {
  if (!employeeId) return undefined;
  const user = findUser(employeeId);
  return user ? { en: user.name_en, ar: user.name_ar } : { en: employeeId, ar: employeeId };
}

const code = (value: string | number): ReactNode => <span className="doc-num">{value}</span>;
const bi = (text: BiText): ReactNode => <Bi en={text.en} ar={text.ar} className="bi--inline" />;
/** A name in both languages, English above Arabic, so a long name never crowds the labels beside it. */
const person = (name: BiText): ReactNode => <Bi en={name.en} ar={name.ar === name.en ? '' : name.ar} stacked />;
/** Text as staff typed it (a guest's name): it wraps inside the slip instead of running off the paper. */
const typed = (text: string): ReactNode => (
  <span dir="auto" style={{ display: 'inline-block', maxWidth: '42mm', overflowWrap: 'anywhere' }}>
    {text}
  </span>
);

/** Label of a tender line: method, the guest's part of an even split, the card or app reference. */
function tenderLabel(payment: Pick<OrderPayment, 'method' | 'part' | 'reference'>): BiText {
  const method = PAYMENT_METHOD_LABELS[payment.method];
  const extras = (lang: 'en' | 'ar') => [payment.part ? translate(m.paperGuest, lang, { n: payment.part }) : '', payment.reference ?? ''].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
  const en = extras('en');
  const ar = extras('ar');
  return { en: en ? `${method.en} (${en})` : method.en, ar: ar ? `${method.ar} (${ar})` : method.ar };
}

export interface OrderPaperProps {
  order: Order;
  kind: PaperKind;
  vat: VatMode;
  /** Restaurant branch of the order: its receipt footer. The premises, licence, C.R. and TIN come from the company profile. */
  branch?: BranchConfig;
  /** Label of the dine-in table (`T4`). */
  tableLabel?: string;
  /** When the bill was printed (the receipt carries its payment time). */
  printedAt?: ISODateTime;
}

/** The receipt of a paid order, or the pro-forma bill of an open one, on 80mm paper. */
export function OrderPaper({ order, kind, vat, branch, tableLabel, printedAt }: OrderPaperProps) {
  const totals = orderTotals(order, vat);
  // A paid order keeps its totals as charged: whether its prices included VAT shows in the frozen figures.
  const pricesIncludeVat = order.totals ? totals.ratePct > 0 && totals.gross !== totals.subtotal : vat.vatEnabled && vat.menuPricesIncludeVat && totals.ratePct > 0;
  const receipt = kind === 'receipt';
  const cashier = receipt ? staffOnPaper(order.cashierId) : undefined;
  const waiter = staffOnPaper(order.waiterId);
  const discountBy = order.discount ? staffOnPaper(order.discount.approvedBy) : undefined;

  const meta: ThermalMeta[] = [
    ...(cashier ? [{ label: m.paperCashier, value: person(cashier) }] : []),
    ...(!receipt && waiter ? [{ label: m.paperWaiter, value: person(waiter) }] : []),
    { label: m.paperOrderType, value: bi(ORDER_MODE_LABELS[order.mode]) },
    ...(tableLabel ? [{ label: m.paperTable, value: code(tableLabel) }] : []),
    ...(order.mode === 'dine_in' && order.guests ? [{ label: m.paperGuests, value: code(order.guests) }] : []),
    ...(order.customerName ? [{ label: m.paperCustomer, value: typed(order.customerName) }] : []),
    ...(order.carPlate ? [{ label: m.paperCar, value: code(order.carPlate) }] : []),
    ...(order.channel ? [{ label: m.paperChannel, value: bi(DELIVERY_CHANNEL_LABELS[order.channel]) }] : []),
    ...(order.externalRef ? [{ label: m.paperAppRef, value: code(order.externalRef) }] : []),
    ...(receipt ? [{ label: m.paperOrder, value: code(order.number) }] : []),
    { label: m.paperTicket, value: code(order.ticketNo) },
    ...(discountBy ? [{ label: m.paperDiscountBy, value: person(discountBy) }] : []),
    ...(order.refund ? [{ label: m.paperStatus, value: bi(m.paperRefunded) }] : []),
  ];

  const branchFooter = branch && (branch.receiptFooter_ar || branch.receiptFooter_en) ? { en: branch.receiptFooter_en, ar: branch.receiptFooter_ar } : undefined;
  const tenders = orderTenders(order);
  const hasCash = order.payments.some((payment) => payment.method === 'cash');

  if (!receipt) {
    return (
      <ThermalReceipt
        branchId={order.branchId}
        title={m.paperProForma}
        number={order.number}
        dateTime={printedAt ?? order.openedAt}
        meta={meta}
        lines={receiptLines(order)}
        totals={totals}
        footer={m.paperProFormaNote}
        pricesIncludeVat={pricesIncludeVat}
      />
    );
  }

  return (
    <ThermalReceipt
      branchId={order.branchId}
      title={rc.taxInvoice}
      number={order.receiptNo ?? order.number}
      dateTime={order.paidAt ?? order.openedAt}
      meta={meta}
      lines={receiptLines(order)}
      totals={totals}
      tenders={order.payments.map((payment) => ({ label: tenderLabel(payment), amount: payment.tendered ?? payment.amount }))}
      change={hasCash ? tenders.change : undefined}
      {...(branchFooter ? { footer: branchFooter } : {})}
      qr={order.receiptNo}
      pricesIncludeVat={pricesIncludeVat}
    />
  );
}

/** File name and dialog title of an order's paper. */
export function paperName(order: Pick<Order, 'receiptNo' | 'number'>, kind: PaperKind): string {
  return kind === 'receipt' ? (order.receiptNo ?? order.number) : `BILL-${order.number}`;
}
