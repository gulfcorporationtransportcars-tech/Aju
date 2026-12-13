/**
 * Paper of the shift & orders module, all on 80mm thermal stock through the print kit: the receipt reprint
 * (`ThermalReceipt`), and the Z-report, the cash movement slip and the refund note (`ThermalReport`).
 *
 * The documents take everything as props (no context, no store), so they can go into `PrintPreview` or `printNow`.
 */
import type { ReactNode } from 'react';
import { getBranch } from '@/core/company';
import { formatDateTime, formatNumber, formatTime } from '@/core/date';
import { translate } from '@/core/i18n';
import { formatAmount } from '@/core/money';
import { Bi, ThermalReceipt, ThermalReport, type BiText, type ThermalMeta, type ThermalReportSection } from '@/core/print';
import type { Baisa, ISODateTime } from '@/core/types';
import {
  CASH_MOVEMENT_LABELS,
  DELIVERY_CHANNEL_LABELS,
  ORDER_MODE_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  orderTenders,
  orderTotals,
  rc,
  receiptLines,
  type BranchConfig,
  type CashMovement,
  type Order,
  type Shift,
  type VatMode,
  type ZReport,
} from '@/sectors/restaurant/data';
import { movementSigned, varianceState, zReportSections, type VarianceState } from './lib';
import { m } from './messages';

/** A person's name in both languages, as printed. */
export interface BiName {
  en: string;
  ar: string;
}

const code = (value: string | number): ReactNode => <span className="doc-num">{value}</span>;
const figure = (value: Baisa): ReactNode => <span className="doc-num">{formatAmount(value)}</span>;
/** Dates on paper are numeric so they read the same in both languages. */
const stamp = (at: ISODateTime): ReactNode => <span className="doc-num">{formatDateTime(at, 'en', 'short')}</span>;
const bi = (text: BiText): ReactNode => <Bi en={text.en} ar={text.ar} className="bi--inline" />;
/** A name in both languages, English above Arabic, so a long name never crowds the labels beside it. */
const person = (name: BiName): ReactNode => <Bi en={name.en} ar={name.ar === name.en ? '' : name.ar} stacked />;
/** Text as staff typed it (a reason, a note, a guest's name): it wraps inside the slip instead of running off the paper. */
const typed = (text: string): ReactNode => (
  <span dir="auto" style={{ display: 'inline-block', maxWidth: '42mm', overflowWrap: 'anywhere' }}>
    {text}
  </span>
);
const SIGNATURE_LINE = <span className="doc-num">________________</span>;

/** The premises are printed by the kit from the company profile; a branch it does not know is named in the facts. */
function branchFact(branch: BranchConfig | undefined): ThermalMeta[] {
  if (!branch || getBranch(branch.id)) return [];
  return [{ label: m.paperBranch, value: person({ en: branch.name_en, ar: branch.name_ar }) }];
}

/* -------------------------------------------------------------------------- */
/*  Receipt                                                                   */
/* -------------------------------------------------------------------------- */

export interface ReceiptDocProps {
  order: Order;
  /** Restaurant branch of the order: receipt footer, and its name when the company profile does not list it. */
  branch?: BranchConfig;
  vat: VatMode;
  cashier?: BiName;
  /** Label of the dine-in table (`T4`). */
  tableLabel?: string;
  /** Marks the slip as a reprint made at this instant. */
  reprintedAt?: ISODateTime;
}

/** The 80mm receipt of a paid order (a simplified tax invoice with C.R. and TIN), as first printed or as a reprint. */
export function ReceiptDoc({ order, branch, vat, cashier, tableLabel, reprintedAt }: ReceiptDocProps) {
  const totals = orderTotals(order, vat);
  // A paid order keeps its totals as they were charged: whether its prices included VAT shows in the frozen figures.
  const pricesIncludeVat = order.totals ? totals.ratePct > 0 && totals.gross !== totals.subtotal : vat.vatEnabled && vat.menuPricesIncludeVat;
  const tenders = orderTenders(order);
  const hasCash = order.payments.some((payment) => payment.method === 'cash');

  const meta: ThermalMeta[] = [
    ...branchFact(branch),
    ...(cashier ? [{ label: m.paperCashier, value: person(cashier) }] : []),
    { label: m.paperOrderType, value: bi(ORDER_MODE_LABELS[order.mode]) },
    ...(tableLabel ? [{ label: m.paperTable, value: code(tableLabel) }] : []),
    ...(order.mode === 'dine_in' && order.guests ? [{ label: m.paperGuests, value: code(order.guests) }] : []),
    ...(order.customerName ? [{ label: m.paperCustomer, value: typed(order.customerName) }] : []),
    ...(order.carPlate ? [{ label: m.paperCar, value: code(order.carPlate) }] : []),
    ...(order.channel ? [{ label: m.paperChannel, value: bi(DELIVERY_CHANNEL_LABELS[order.channel]) }] : []),
    ...(order.externalRef ? [{ label: m.paperAppRef, value: code(order.externalRef) }] : []),
    { label: m.paperOrder, value: code(order.number) },
    { label: m.paperTicket, value: code(order.ticketNo) },
    ...(order.refund ? [{ label: m.paperStatus, value: bi(m.paperRefunded) }, { label: m.paperRefundDate, value: stamp(order.refund.at) }] : []),
    ...(reprintedAt ? [{ label: m.paperReprint, value: stamp(reprintedAt) }] : []),
  ];

  const footer = branch && (branch.receiptFooter_ar || branch.receiptFooter_en) ? { en: branch.receiptFooter_en, ar: branch.receiptFooter_ar } : undefined;

  return (
    <ThermalReceipt
      branchId={order.branchId}
      title={rc.taxInvoice}
      number={order.receiptNo ?? order.number}
      dateTime={order.paidAt ?? order.openedAt}
      meta={meta}
      lines={receiptLines(order)}
      totals={totals}
      tenders={order.payments.map((payment) => ({
        label: payment.part
          ? {
              en: `${PAYMENT_METHOD_LABELS[payment.method].en} (${translate(m.paperPart, 'en', { n: payment.part })})`,
              ar: `${PAYMENT_METHOD_LABELS[payment.method].ar} (${translate(m.paperPart, 'ar', { n: payment.part })})`,
            }
          : PAYMENT_METHOD_LABELS[payment.method],
        amount: payment.tendered ?? payment.amount,
      }))}
      change={hasCash ? tenders.change : undefined}
      footer={footer}
      qr={order.receiptNo}
      pricesIncludeVat={pricesIncludeVat}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Z-report                                                                  */
/* -------------------------------------------------------------------------- */

export const VARIANCE_LABELS: Record<VarianceState, BiText> = { balanced: m.balanced, over: m.over, short: m.short };

export interface ZReportDocProps {
  z: ZReport;
  /** Drawer movements of the shift, in the order they were recorded. */
  movements: readonly CashMovement[];
  note?: string;
  cashier: BiName;
  closedBy: BiName;
  branch?: BranchConfig;
}

/** End-of-shift Z-report on 80mm paper: sales, tenders, order types, voids and refunds, the drawer reconciliation and the movements. */
export function ZReportDoc({ z, movements, note, cashier, closedBy, branch }: ZReportDocProps) {
  const state = varianceState(z.variance);
  const sections: ThermalReportSection[] = zReportSections(z).map((section) => ({
    heading: section.heading,
    rows: section.lines.map((line) => {
      const isVariance = section.id === 'drawer' && line.label === rc.variance;
      const suffix = isVariance ? VARIANCE_LABELS[state] : null;
      const withCount = (text: string) => (line.count !== undefined ? `${text} (${line.count})` : text);
      return {
        label: suffix
          ? { en: `${line.label.en} (${suffix.en.toLowerCase()})`, ar: `${line.label.ar} (${suffix.ar})` }
          : { en: withCount(line.label.en), ar: withCount(line.label.ar) },
        value: line.kind === 'count' ? code(formatNumber(line.value)) : figure(line.value),
        emphasis: line.emphasis,
      };
    }),
  }));

  if (movements.length > 0) {
    sections.push({
      heading: m.zMovements,
      rows: movements.map((movement) => {
        const time = formatTime(movement.at, 'en');
        return {
          label: { en: `${CASH_MOVEMENT_LABELS[movement.kind].en} ${time}`, ar: `${CASH_MOVEMENT_LABELS[movement.kind].ar} ${time}` },
          value: figure(movementSigned(movement)),
        };
      }),
    });
  }
  if (z.openOrdersAtClose > 0 || note) {
    sections.push({
      rows: [
        ...(z.openOrdersAtClose > 0 ? [{ label: m.paperOpenOrders, value: code(z.openOrdersAtClose) }] : []),
        ...(note ? [{ label: m.noteLabel, value: typed(note) }] : []),
      ],
    });
  }
  sections.push({
    heading: m.zSignatures,
    rows: [
      { label: m.cashierSignature, value: SIGNATURE_LINE },
      { label: m.managerSignature, value: SIGNATURE_LINE },
    ],
  });

  return (
    <ThermalReport
      branchId={z.branchId}
      title={m.zReportPaperTitle}
      meta={[
        ...branchFact(branch),
        { label: m.paperShift, value: code(z.shiftNumber) },
        { label: m.paperOpened, value: stamp(z.openedAt) },
        { label: m.paperClosed, value: stamp(z.closedAt) },
        { label: m.paperCashier, value: person(cashier) },
        ...(closedBy.en === cashier.en && closedBy.ar === cashier.ar ? [] : [{ label: m.paperClosedBy, value: person(closedBy) }]),
      ]}
      sections={sections}
      footer={m.endOfReport}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Cash movement slip                                                        */
/* -------------------------------------------------------------------------- */

const SLIP_TITLES: Record<CashMovement['kind'], BiText> = { drop: m.paperDropSlip, pay_out: m.paperPayOutSlip, pay_in: m.paperPayInSlip };

/** Title of a movement's slip, also used to name the preview. */
export const slipTitle = (kind: CashMovement['kind']): BiText => SLIP_TITLES[kind];

export interface CashSlipDocProps {
  shift: Pick<Shift, 'number' | 'branchId'>;
  movement: CashMovement;
  by: BiName;
  branch?: BranchConfig;
}

/** The slip that goes into the safe bag with a cash drop (or is filed for a pay-out / pay-in). */
export function CashSlipDoc({ shift, movement, by, branch }: CashSlipDocProps) {
  return (
    <ThermalReport
      branchId={shift.branchId}
      title={SLIP_TITLES[movement.kind]}
      meta={[
        ...branchFact(branch),
        { label: m.paperShift, value: code(shift.number) },
        { label: m.paperTime, value: stamp(movement.at) },
        { label: m.paperBy, value: person(by) },
      ]}
      sections={[
        {
          rows: [
            { label: m.paperAmount, value: figure(movement.amount), emphasis: true },
            { label: m.paperReason, value: typed(movement.reason) },
          ],
        },
        {
          heading: m.zSignatures,
          rows: [
            { label: m.cashierSignature, value: SIGNATURE_LINE },
            { label: m.paperReceivedBy, value: SIGNATURE_LINE },
          ],
        },
      ]}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Refund note                                                               */
/* -------------------------------------------------------------------------- */

const REFUND_ROWS: Record<(typeof PAYMENT_METHODS)[number], BiText> = { cash: m.refundsCash, card: m.refundsCard, delivery_app: m.refundsApp };

export interface RefundNoteDocProps {
  order: Order;
  by?: BiName;
  approvedBy?: BiName;
  branch?: BranchConfig;
}

/** Proof of a refund for the guest and the till: what was paid back, how, why and who approved it. */
export function RefundNoteDoc({ order, by, approvedBy, branch }: RefundNoteDocProps) {
  const refund = order.refund;
  if (!refund) return null;
  return (
    <ThermalReport
      branchId={order.branchId}
      title={m.paperRefundNote}
      meta={[
        ...branchFact(branch),
        { label: m.paperReceipt, value: code(order.receiptNo ?? order.number) },
        ...(order.paidAt ? [{ label: m.paperReceiptDate, value: stamp(order.paidAt) }] : []),
        { label: m.paperRefundDate, value: stamp(refund.at) },
        { label: m.paperOrder, value: code(order.number) },
        ...(by ? [{ label: m.paperCashier, value: person(by) }] : []),
      ]}
      sections={[
        {
          rows: [
            ...PAYMENT_METHODS.filter((method) => refund[method] > 0).map((method) => ({ label: REFUND_ROWS[method], value: figure(refund[method]) })),
            ...(order.totals && order.totals.vat > 0 ? [{ label: m.paperOfWhichVat, value: figure(order.totals.vat) }] : []),
            { label: m.paperRefundTotal, value: figure(refund.total), emphasis: true },
          ],
        },
        {
          rows: [
            ...(order.void?.reason ? [{ label: m.paperReason, value: typed(order.void.reason) }] : []),
            ...(approvedBy ? [{ label: m.paperApprovedBy, value: person(approvedBy) }] : []),
          ],
        },
        { heading: m.zSignatures, rows: [{ label: m.paperGuestSignature, value: SIGNATURE_LINE }] },
      ]}
    />
  );
}
