/**
 * The café's 80mm paper for an order, printed the same way wherever it is printed (the till after payment, the
 * orders register as a reprint): the receipt of a paid order — a simplified tax invoice with C.R. and TIN,
 * tenders, change and a QR of the receipt number — and the pro-forma bill printed before payment.
 *
 * Takes everything as props — no context, no store — so it can go into `PrintPreview`, `PaperFit` or `printNow`.
 */
import type { ReactNode } from 'react';
import { BRANCHES } from '@/core/company';
import { formatDateTime } from '@/core/date';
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
import { paper } from './messages';
import { staffBi, type BiName } from './people';

export type PaperKind = 'receipt' | 'bill';

/** A person's name in both languages as printed; `undefined` without an employee id. */
export function staffOnPaper(employeeId: string | undefined): BiText | undefined {
  return employeeId ? staffBi(employeeId) : undefined;
}

const code = (value: string | number): ReactNode => <span className="doc-num">{value}</span>;
const bi = (text: BiText): ReactNode => <Bi en={text.en} ar={text.ar} className="bi--inline" />;
/** Dates on paper are numeric so they read the same in both languages. */
const stamp = (at: ISODateTime): ReactNode => <span className="doc-num">{formatDateTime(at, 'en', 'short')}</span>;
/** A name in both languages, English above Arabic, so a long name never crowds the labels beside it. */
const person = (name: BiName): ReactNode => <Bi en={name.en} ar={name.ar === name.en ? '' : name.ar} stacked />;
/** Text as staff typed it (a guest's name): it wraps inside the slip instead of running off the paper. */
const typed = (text: string): ReactNode => (
  <span dir="auto" style={{ display: 'inline-block', maxWidth: '42mm', overflowWrap: 'anywhere' }}>
    {text}
  </span>
);

/**
 * The premises — name, address and municipal licence — are printed by the kit's letterhead, for a branch opened
 * on the Branches screen too (the data layer registers it with `registerBranchLookup`). The company profile has
 * one telephone number; a café branch with its own number prints it among the facts.
 */
export function branchFacts(branch: BranchConfig | undefined): ThermalMeta[] {
  if (!branch?.phone || BRANCHES.some((known) => known.id === branch.id)) return [];
  return [{ label: paper.branchPhone, value: code(branch.phone) }];
}

/** Label of a tender line: method, the guest's part of an even split, the card or app reference. */
function tenderLabel(payment: Pick<OrderPayment, 'method' | 'part' | 'reference'>): BiText {
  const method = PAYMENT_METHOD_LABELS[payment.method];
  const extras = (lang: 'en' | 'ar') =>
    [payment.part ? translate(paper.guest, lang, { n: payment.part }) : '', payment.reference ?? ''].filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
  const en = extras('en');
  const ar = extras('ar');
  return { en: en ? `${method.en} (${en})` : method.en, ar: ar ? `${method.ar} (${ar})` : method.ar };
}

export interface OrderPaperProps {
  order: Order;
  kind: PaperKind;
  vat: VatMode;
  /** Restaurant branch of the order: its receipt footer, and its name when the company profile does not list it. */
  branch?: BranchConfig;
  /** Label of the dine-in table (`T4`). */
  tableLabel?: string;
  /** When the bill was printed (the receipt carries its payment time). */
  printedAt?: ISODateTime;
  /** Marks a receipt as a reprint made at this instant. */
  reprintedAt?: ISODateTime;
}

/** The receipt of a paid order, or the pro-forma bill of an open one, on 80mm paper. */
export function OrderPaper({ order, kind, vat, branch, tableLabel, printedAt, reprintedAt }: OrderPaperProps) {
  const totals = orderTotals(order, vat);
  // A paid order keeps its totals as charged: whether its prices included VAT shows in the frozen figures.
  const pricesIncludeVat = order.totals ? totals.ratePct > 0 && totals.gross !== totals.subtotal : vat.vatEnabled && vat.menuPricesIncludeVat && totals.ratePct > 0;
  const receipt = kind === 'receipt';
  const cashier = receipt ? staffOnPaper(order.cashierId) : undefined;
  const waiter = staffOnPaper(order.waiterId);
  const discountBy = order.discount ? staffOnPaper(order.discount.approvedBy) : undefined;

  const meta: ThermalMeta[] = [
    ...branchFacts(branch),
    ...(cashier ? [{ label: paper.cashier, value: person(cashier) }] : []),
    ...(!receipt && waiter ? [{ label: paper.waiter, value: person(waiter) }] : []),
    { label: paper.orderType, value: bi(ORDER_MODE_LABELS[order.mode]) },
    ...(tableLabel ? [{ label: paper.table, value: code(tableLabel) }] : []),
    ...(order.mode === 'dine_in' && order.guests ? [{ label: paper.guests, value: code(order.guests) }] : []),
    ...(order.customerName ? [{ label: paper.customer, value: typed(order.customerName) }] : []),
    ...(order.carPlate ? [{ label: paper.car, value: code(order.carPlate) }] : []),
    ...(order.channel ? [{ label: paper.channel, value: bi(DELIVERY_CHANNEL_LABELS[order.channel]) }] : []),
    ...(order.externalRef ? [{ label: paper.appRef, value: code(order.externalRef) }] : []),
    ...(receipt ? [{ label: paper.order, value: code(order.number) }] : []),
    { label: paper.ticket, value: code(order.ticketNo) },
    ...(discountBy ? [{ label: paper.discountBy, value: person(discountBy) }] : []),
    ...(order.refund ? [{ label: paper.status, value: bi(paper.refunded) }, { label: paper.refundDate, value: stamp(order.refund.at) }] : []),
    ...(receipt && reprintedAt ? [{ label: paper.reprint, value: stamp(reprintedAt) }] : []),
  ];

  const branchFooter = branch && (branch.receiptFooter_ar || branch.receiptFooter_en) ? { en: branch.receiptFooter_en, ar: branch.receiptFooter_ar } : undefined;
  const tenders = orderTenders(order);
  const hasCash = order.payments.some((payment) => payment.method === 'cash');

  if (!receipt) {
    return (
      <ThermalReceipt
        branchId={order.branchId}
        title={paper.proForma}
        number={order.number}
        dateTime={printedAt ?? order.openedAt}
        meta={meta}
        lines={receiptLines(order)}
        totals={totals}
        footer={paper.proFormaNote}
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
