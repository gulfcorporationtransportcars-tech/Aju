/**
 * Printable sales documents, built only from the print kit: quotation, sales order, delivery challan
 * (no prices, receiver signature box), VAT tax invoice (C.R. and TIN on the letterhead, customer C.R. /
 * VATIN, amount in words, PAID stamp), the 80 mm counter receipt and the customer statement.
 *
 * Paper is bilingual and fixed left-to-right, so nothing here follows the interface language.
 */
import type { ReactNode } from 'react';
import { findUser } from '@/core/auth';
import { COMPANY } from '@/core/company';
import { arabicDays, formatDate, formatNumber, formatTime } from '@/core/date';
import { common } from '@/core/i18n/common';
import { formatAmount } from '@/core/money';
import {
  Bi,
  DocTable,
  DocTotals,
  DocumentSheet,
  ThermalReceipt,
  type BiText,
  type DocKeyValue,
  type DocTableColumn,
} from '@/core/print';
import type { Baisa, ISODate } from '@/core/types';
import { ATTENTION, freeTextLine } from '@/sectors/construction/shared/print';
import {
  invoiceBalance,
  invoiceStatusLabels,
  paymentMethodLabels,
  quotationStatus,
  quotationStatusLabels,
  reasonText,
  salesOrderStatusLabels,
  unitLabels,
  type Customer,
  type DeliveryChallan,
  type Quotation,
  type SalesInvoice,
  type SalesLine,
  type SalesOrder,
  type StatementLine,
  type Unit,
} from '@/sectors/construction/data';

/* --------------------------------- helpers -------------------------------- */

/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (date: ISODate | undefined) => <span className="doc-num">{date ? formatDate(date, 'en', 'short') : '—'}</span>;
const figure = (value: Baisa) => <span className="doc-num">{formatAmount(value)}</span>;
const count = (value: number) => <span className="doc-num">{formatNumber(value, { maxDecimals: 4 })}</span>;
const code = (value: string) => <span className="doc-num">{value}</span>;
const unitOf = (unit: Unit) => <Bi en={unitLabels[unit].en} ar={unitLabels[unit].ar} className="bi--inline" />;
/** Left-to-right mark: keeps a phone number or a code in reading order inside Arabic text. */
const LRM = '‎';
/** Keeps a figure with its unit ("50 kg") and the sides of a dimension ("2.4 × 4.8") on one line. */
const glue = (text: string) =>
  text.replace(/(\d)\s(?=[^\s\d(),،]{1,6}(?:[\s),،.]|$))/gu, '$1 ').replace(/\s×\s/g, ' × ');

const TITLES = {
  quotation: { en: 'Quotation', ar: 'عرض سعر' },
  salesOrder: { en: 'Sales Order', ar: 'أمر بيع' },
  challan: { en: 'Delivery Challan', ar: 'إشعار تسليم' },
  statement: { en: 'Statement of Account', ar: 'كشف حساب' },
} as const satisfies Record<string, BiText>;

const LABELS = {
  date: { en: 'Date', ar: 'التاريخ' },
  validUntil: { en: 'Valid until', ar: 'ساري حتى' },
  paymentTerms: { en: 'Payment terms', ar: 'شروط السداد' },
  preparedBy: { en: 'Prepared by', ar: 'أعدّه' },
  customerLpo: { en: 'Customer LPO no.', ar: 'رقم أمر شراء العميل' },
  lpoDate: { en: 'LPO date', ar: 'تاريخ أمر الشراء' },
  quotationRef: { en: 'Quotation ref.', ar: 'مرجع عرض السعر' },
  salesOrder: { en: 'Sales order', ar: 'أمر البيع' },
  deliveryAddress: { en: 'Delivery address', ar: 'عنوان التسليم' },
  challans: { en: 'Delivery challans', ar: 'إشعارات التسليم' },
  invoiceDate: { en: 'Invoice date', ar: 'تاريخ الفاتورة' },
  paymentType: { en: 'Payment', ar: 'السداد' },
  dispatchTime: { en: 'Dispatch time', ar: 'وقت الخروج' },
  vehicle: { en: 'Vehicle plate', ar: 'رقم المركبة' },
  driver: { en: 'Driver', ar: 'السائق' },
  receiver: { en: 'Receiver', ar: 'المستلم' },
  customer: { en: 'Customer', ar: 'العميل' },
  billTo: { en: 'Bill to', ar: 'الفاتورة إلى' },
  deliverTo: { en: 'Deliver to', ar: 'التسليم إلى' },
  quotationTo: { en: 'Quotation to', ar: 'عرض مقدَّم إلى' },
  soldTo: { en: 'Sold to', ar: 'المشتري' },
  cashier: { en: 'Served by', ar: 'البائع' },
  refunded: { en: 'Refunded', ar: 'المبلغ المردود' },
  voidReason: { en: 'Reason for void', ar: 'سبب الإلغاء' },
  statementDate: { en: 'Statement date', ar: 'تاريخ الكشف' },
  creditLimit: { en: 'Credit limit', ar: 'الحد الائتماني' },
  closingBalance: { en: 'Balance due (OMR)', ar: 'الرصيد المستحق (ر.ع.)' },
} as const satisfies Record<string, BiText>;

const FOR_COMPANY: BiText = { en: `For ${COMPANY.name_en}`, ar: `عن ${COMPANY.name_ar}` };
const SALES_OF_COMPANY: BiText = { en: `Sales, ${COMPANY.name_en}`, ar: `المبيعات: ${COMPANY.name_ar}` };
const ACCOUNTS_OF_COMPANY: BiText = { en: `Accounts, ${COMPANY.name_en}`, ar: `الحسابات: ${COMPANY.name_ar}` };

const cashTerms: BiText = { en: 'Cash on delivery', ar: 'نقداً عند الاستلام' };
const termsOf = (customer: Customer | undefined): ReactNode =>
  customer && customer.type === 'credit' ? (
    <Bi en={`Net ${customer.paymentTermsDays} days`} ar={`${arabicDays(customer.paymentTermsDays)} من تاريخ الفاتورة`} />
  ) : (
    <Bi en={cashTerms.en} ar={cashTerms.ar} />
  );

/** A staff member's name in both languages, from the employee id stored on the document. */
function staff(employeeId: string | undefined): ReactNode {
  const user = findUser(employeeId);
  return user ? <Bi en={user.name_en} ar={user.name_ar} /> : code(employeeId ?? '—');
}

/** Name, address, C.R. / VATIN and phone of the customer — the lines of a party block. */
function customerLines(customer: Customer | undefined, buyerName?: string): ReactNode[] {
  if (!customer) return [];
  const lines: ReactNode[] = [];
  if (buyerName) lines.push(<strong dir="auto" className="block text-start">{buyerName}</strong>);
  lines.push(<Bi en={customer.name_en} ar={customer.name_ar} />);
  if (customer.address_en || customer.address_ar) lines.push(<Bi en={customer.address_en} ar={customer.address_ar} />);
  if (customer.cr || customer.vatin) {
    const en = [customer.cr ? `C.R. No. ${customer.cr}` : '', customer.vatin ? `VATIN ${customer.vatin}` : ''].filter(Boolean).join(', ');
    const ar = [customer.cr ? `س.ت ${customer.cr}` : '', customer.vatin ? `رقم التعريف الضريبي ${LRM}${customer.vatin}` : '']
      .filter(Boolean)
      .join('، ');
    lines.push(<Bi en={en} ar={ar} />);
  }
  if (customer.phone) lines.push(<Bi en={`Tel. ${customer.phone}`} ar={`هاتف ${LRM}${customer.phone}`} />);
  if (customer.contactName) lines.push(freeTextLine(customer, 'contactName', ATTENTION));
  return lines;
}

/**
 * The contact person, typed in one language: printed once, on that language's side, with the matching
 * "Attn." / "عناية" — never an English name inside the Arabic line or the other way round.
 */
function attention(name: string): ReactNode {
  const arabic = /[\u0600-\u06FF]/.test(name);
  return (
    <span dir={arabic ? 'rtl' : 'ltr'} className="block text-start">
      {arabic ? `عناية: ${name}` : `Attn. ${name}`}
    </span>
  );
}

type PricedLine = Pick<SalesLine, 'skuCode' | 'name_en' | 'name_ar' | 'qty' | 'unit' | 'unitPrice' | 'discountPct' | 'amount'>;

/** Columns of the priced documents: #, description in both languages (SKU code under the English), qty, unit, price, discount, amount. */
function pricedColumns(lines: readonly PricedLine[]): DocTableColumn<PricedLine>[] {
  const discounted = lines.some((line) => line.discountPct > 0);
  return [
    { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_line, index) => count(index + 1), width: '8mm' },
    {
      key: 'en',
      header: { en: 'Description', ar: '' },
      cell: (line) => (
        <>
          {glue(line.name_en)}
          <br />
          {code(line.skuCode)}
        </>
      ),
    },
    { key: 'ar', header: { en: '', ar: 'الوصف' }, cell: (line) => glue(line.name_ar), align: 'end' },
    { key: 'qty', header: common.qty, cell: (line) => count(line.qty), align: 'end', width: '17mm' },
    { key: 'unit', header: common.unit, cell: (line) => unitOf(line.unit), width: '19mm' },
    { key: 'price', header: common.unitPrice, cell: (line) => figure(line.unitPrice), align: 'end', width: '20mm' },
    ...(discounted
      ? [
          {
            key: 'discount',
            header: { en: 'Disc. %', ar: 'الخصم %' },
            cell: (line: PricedLine) => (line.discountPct > 0 ? count(line.discountPct) : ''),
            align: 'end' as const,
            width: '16mm',
          },
        ]
      : []),
    { key: 'amount', header: common.amountOmr, cell: (line) => figure(line.amount), align: 'end', width: '24mm' },
  ];
}

/** Free-text notes typed on a document: printed as typed, line breaks kept, each line in its own direction. */
function notesOf(text: string | undefined): ReactNode {
  if (!text) return undefined;
  return text.split('\n').map((line, index) => (
    <p key={index} dir="auto" className="text-start">
      {line}
    </p>
  ));
}

/* -------------------------------- quotation -------------------------------- */

export function QuotationDocument({ quotation, customer }: { quotation: Quotation; customer: Customer | undefined }) {
  const status = quotationStatus(quotation);
  return (
    <DocumentSheet
      title={TITLES.quotation}
      number={quotation.number}
      status={status === 'sent' ? undefined : quotationStatusLabels[status]}
      meta={[
        { label: LABELS.date, value: day(quotation.date) },
        { label: LABELS.validUntil, value: day(quotation.validUntil) },
        { label: LABELS.paymentTerms, value: termsOf(customer) },
        { label: LABELS.preparedBy, value: staff(quotation.createdBy) },
      ]}
      parties={[{ heading: LABELS.quotationTo, lines: customerLines(customer) }]}
      totals={<DocTotals totals={quotation.totals} />}
      amountInWords={quotation.totals.total}
      notes={notesOf(quotation.notes)}
      signatures={[
        FOR_COMPANY,
        { en: 'Customer acceptance, signature and stamp', ar: 'قبول العميل: التوقيع والختم' },
      ]}
    >
      <DocTable columns={pricedColumns(quotation.lines)} rows={quotation.lines} rowKey={(line) => line.id} />
    </DocumentSheet>
  );
}

/* ------------------------------- sales order ------------------------------- */

export function SalesOrderDocument({
  order,
  customer,
  quotationNumber,
}: {
  order: SalesOrder;
  customer: Customer | undefined;
  quotationNumber?: string;
}) {
  const meta: DocKeyValue[] = [
    { label: LABELS.date, value: day(order.date) },
    { label: LABELS.customerLpo, value: code(order.lpoNumber ?? '—') },
    { label: LABELS.lpoDate, value: day(order.lpoDate) },
    { label: LABELS.paymentTerms, value: termsOf(customer) },
    ...(quotationNumber ? [{ label: LABELS.quotationRef, value: code(quotationNumber) }] : []),
    { label: LABELS.preparedBy, value: staff(order.createdBy) },
  ];
  return (
    <DocumentSheet
      title={TITLES.salesOrder}
      number={order.number}
      status={order.status === 'cancelled' || order.status === 'closed' ? salesOrderStatusLabels[order.status] : undefined}
      meta={meta}
      parties={[
        { heading: LABELS.customer, lines: customerLines(customer) },
        ...(order.deliveryAddress ? [{ heading: LABELS.deliveryAddress, lines: [<span dir="auto" className="block text-start">{order.deliveryAddress}</span>] }] : []),
      ]}
      totals={<DocTotals totals={order.totals} />}
      amountInWords={order.totals.total}
      notes={notesOf(order.notes)}
      signatures={[
        SALES_OF_COMPANY,
        { en: 'Customer confirmation', ar: 'تأكيد العميل' },
      ]}
    >
      <DocTable columns={pricedColumns(order.lines)} rows={order.lines} rowKey={(line) => line.id} />
    </DocumentSheet>
  );
}

/* ----------------------------- delivery challan ---------------------------- */

type ChallanRow = DeliveryChallan['lines'][number];

const challanColumns: readonly DocTableColumn<ChallanRow>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_line, index) => count(index + 1), width: '8mm' },
  { key: 'code', header: { en: 'SKU code', ar: 'رمز الصنف' }, cell: (line) => code(line.skuCode), width: '30mm' },
  { key: 'en', header: { en: 'Description', ar: '' }, cell: (line) => glue(line.name_en) },
  { key: 'ar', header: { en: '', ar: 'الوصف' }, cell: (line) => glue(line.name_ar), align: 'end' },
  { key: 'qty', header: { en: 'Qty delivered', ar: 'الكمية المسلَّمة' }, cell: (line) => count(line.qty), align: 'end', width: '24mm' },
  { key: 'unit', header: common.unit, cell: (line) => unitOf(line.unit), width: '22mm' },
];

/** Dispatch note that travels with the goods: quantities only, never prices, with a box for the receiver's signature. */
export function ChallanDocument({
  challan,
  order,
  customer,
}: {
  challan: DeliveryChallan;
  order: SalesOrder | undefined;
  customer: Customer | undefined;
}) {
  return (
    <DocumentSheet
      title={TITLES.challan}
      number={challan.number}
      meta={[
        { label: LABELS.date, value: day(challan.date) },
        { label: LABELS.dispatchTime, value: <span className="doc-num">{formatTime(challan.dispatchedAt, 'en')}</span> },
        { label: LABELS.salesOrder, value: code(order?.number ?? '—') },
        { label: LABELS.customerLpo, value: code(order?.lpoNumber ?? '—') },
        { label: LABELS.vehicle, value: code(challan.vehiclePlate) },
        // Names typed in one language print once, on that language's side of the cell.
        { label: LABELS.driver, value: <span dir="auto" className="block text-start">{challan.driverName}</span> },
        { label: LABELS.receiver, value: <span dir="auto" className="block text-start">{challan.receiverName}</span> },
        { label: { en: 'Dispatched by', ar: 'صرفه' }, value: staff(challan.createdBy) },
      ]}
      parties={[
        { heading: LABELS.deliverTo, lines: customerLines(customer) },
        ...(order?.deliveryAddress ? [{ heading: LABELS.deliveryAddress, lines: [<span dir="auto" className="block text-start">{order.deliveryAddress}</span>] }] : []),
      ]}
      notes={
        challan.notes
          ? notesOf(challan.notes)
          : {
              en: 'Goods received in good order and condition. Shortages or damage must be noted on this challan at delivery.',
              ar: 'استُلمت البضاعة بحالة جيدة. يُدوَّن أي نقص أو تلف على هذا الإشعار عند التسليم.',
            }
      }
      signatures={[
        { en: 'Storekeeper', ar: 'أمين المستودع' },
        { en: 'Driver', ar: 'السائق' },
        { en: 'Received by: name, signature, date', ar: 'المستلم: الاسم والتوقيع والتاريخ' },
      ]}
    >
      <DocTable columns={challanColumns} rows={challan.lines} rowKey={(line) => line.orderLineId} />
    </DocumentSheet>
  );
}

/* -------------------------------- tax invoice ------------------------------ */

export interface InvoiceDocumentProps {
  invoice: SalesInvoice;
  customer: Customer | undefined;
  order?: SalesOrder;
  /** Numbers of the delivery challans the invoice covers. */
  challanNumbers?: readonly string[];
}

const invoiceStamp = (invoice: SalesInvoice): BiText | undefined => {
  if (invoice.status === 'paid') return { en: 'PAID', ar: 'مدفوعة' };
  if (invoice.status === 'void') return { en: 'VOID', ar: 'ملغاة' };
  if (invoice.status === 'partially_paid') return invoiceStatusLabels.partially_paid;
  return undefined;
};

/** A4 VAT tax invoice. The letterhead and the page footer carry the company's C.R. and TIN. */
export function InvoiceDocument({ invoice, customer, order, challanNumbers = [] }: InvoiceDocumentProps) {
  const balance = invoiceBalance(invoice);
  const counter = invoice.kind === 'counter';
  const method = invoice.payments[0]?.method;
  const meta: DocKeyValue[] = [
    { label: LABELS.invoiceDate, value: day(invoice.date) },
    {
      label: LABELS.paymentType,
      value:
        invoice.paymentType === 'credit' ? (
          <Bi en="Credit" ar="آجل" />
        ) : (
          <Bi en={method ? paymentMethodLabels[method].en : 'Cash'} ar={method ? paymentMethodLabels[method].ar : 'نقداً'} />
        ),
    },
    ...(invoice.paymentType === 'credit'
      ? [
          { label: common.dueDate, value: day(invoice.dueDate) },
          { label: LABELS.paymentTerms, value: termsOf(customer) },
        ]
      : []),
    ...(order
      ? [
          { label: LABELS.salesOrder, value: code(order.number) },
          { label: LABELS.customerLpo, value: code(order.lpoNumber ?? '—') },
        ]
      : []),
    ...(challanNumbers.length > 0 ? [{ label: LABELS.challans, value: code(challanNumbers.join(', ')) }] : []),
    { label: counter ? LABELS.cashier : LABELS.preparedBy, value: staff(invoice.createdBy) },
  ];
  const extraRows =
    invoice.status === 'void'
      ? invoice.refundedAmount
        ? [{ label: LABELS.refunded, value: invoice.refundedAmount, negative: true }]
        : []
      : invoice.paymentType === 'credit' || balance > 0
        ? [
            { label: common.paid, value: invoice.paidAmount, negative: true },
            { label: common.balanceDue, value: balance, emphasis: true },
          ]
        : [];
  return (
    <DocumentSheet
      // An invoice that charged no VAT (VAT switched off when it was issued) is not a tax invoice.
      title={invoice.totals.ratePct > 0 ? common.taxInvoice : { en: 'Invoice', ar: 'فاتورة' }}
      number={invoice.number}
      status={invoiceStamp(invoice)}
      meta={meta}
      parties={[{ heading: counter ? LABELS.soldTo : LABELS.billTo, lines: customerLines(customer, invoice.buyerName) }]}
      totals={<DocTotals totals={invoice.totals} extraRows={extraRows} />}
      amountInWords={invoice.totals.total}
      notes={
        invoice.status === 'void' && invoice.voidReason ? (
          invoice.voidReason_en && invoice.voidReason_ar ? (
            // Given in both languages: each language on its own line.
            <Bi
              en={`${LABELS.voidReason.en}: ${reasonText(invoice, 'voidReason', 'en')}`}
              ar={`${LABELS.voidReason.ar}: ${reasonText(invoice, 'voidReason', 'ar')}`}
            />
          ) : (
            <p>
              <Bi en={LABELS.voidReason.en} ar={LABELS.voidReason.ar} className="bi--inline" /> <bdi>{invoice.voidReason}</bdi>
            </p>
          )
        ) : undefined
      }
      signatures={[
        FOR_COMPANY,
        { en: 'Received by', ar: 'المستلم' },
      ]}
    >
      <DocTable columns={pricedColumns(invoice.lines)} rows={invoice.lines} rowKey={(line) => line.id} />
    </DocumentSheet>
  );
}

/** 80 mm till receipt of a counter sale — a simplified tax invoice with C.R. and TIN in its header. */
export function CounterReceipt({ invoice, customer }: { invoice: SalesInvoice; customer: Customer | undefined }) {
  const cashier = findUser(invoice.createdBy);
  const payment = invoice.payments[0];
  const buyer = invoice.buyerName ?? (customer && !customer.walkIn ? customer.name_en : undefined);
  return (
    <ThermalReceipt
      number={invoice.number}
      dateTime={invoice.issuedAt}
      meta={[
        // The cashier's name in both languages, as the A4 invoice prints it.
        {
          label: { en: 'Cashier', ar: 'الكاشير' },
          value: cashier ? <Bi en={cashier.name_en} ar={cashier.name_ar} /> : code(invoice.createdBy),
        },
        ...(buyer ? [{ label: LABELS.customer, value: <span dir="auto">{buyer}</span> }] : []),
        ...(customer?.vatin ? [{ label: common.vatin, value: code(customer.vatin) }] : []),
        ...(invoice.status === 'void' ? [{ label: common.status, value: <Bi en="VOID" ar="ملغاة" className="bi--inline" /> }] : []),
      ]}
      lines={invoice.lines.map((line) => ({
        name_en: `${glue(line.name_en)} (${unitLabels[line.unit].en})`,
        name_ar: `${glue(line.name_ar)} (${unitLabels[line.unit].ar})`,
        qty: line.qty,
        unitPrice: line.unitPrice,
        total: line.amount,
        ...(line.discountPct > 0
          ? { note: `Discount ${formatNumber(line.discountPct, { maxDecimals: 2 })}% / خصم ${formatNumber(line.discountPct, { maxDecimals: 2 })}%` }
          : {}),
      }))}
      totals={invoice.totals}
      tenders={
        payment
          ? [{ label: paymentMethodLabels[payment.method], amount: invoice.tendered ?? payment.amount }]
          : []
      }
      {...(invoice.change !== undefined ? { change: invoice.change } : {})}
      footer={{ en: 'Thank you. Goods are returnable within 7 days with this receipt.', ar: 'شكراً لكم. تُقبل المرتجعات خلال 7 أيام مع هذا الإيصال.' }}
    />
  );
}

/* --------------------------------- statement ------------------------------- */

const statementColumns: readonly DocTableColumn<StatementLine>[] = [
  { key: 'date', header: LABELS.date, cell: (line) => day(line.date), width: '24mm' },
  { key: 'ref', header: { en: 'Reference', ar: 'المرجع' }, cell: (line) => code(line.ref) },
  {
    key: 'kind',
    header: { en: 'Entry', ar: 'البيان' },
    cell: (line) => (line.kind === 'invoice' ? <Bi en="Tax invoice" ar="فاتورة ضريبية" /> : <Bi en="Payment received" ar="دفعة مستلمة" />),
    width: '46mm',
  },
  { key: 'debit', header: { en: 'Debit', ar: 'مدين' }, cell: (line) => (line.debit ? figure(line.debit) : ''), align: 'end', width: '24mm' },
  { key: 'credit', header: { en: 'Credit', ar: 'دائن' }, cell: (line) => (line.credit ? figure(line.credit) : ''), align: 'end', width: '24mm' },
  { key: 'balance', header: { en: 'Balance', ar: 'الرصيد' }, cell: (line) => figure(line.balance), align: 'end', width: '26mm' },
];

/** Statement of account: every invoice and receipt in date order with the running balance. */
export function StatementDocument({
  customer,
  statement,
  asOf,
  creditLimit,
}: {
  customer: Customer;
  statement: readonly StatementLine[];
  asOf: ISODate;
  creditLimit: Baisa;
}) {
  const debit = statement.reduce((sum, line) => sum + line.debit, 0);
  const credit = statement.reduce((sum, line) => sum + line.credit, 0);
  const closing = statement.length > 0 ? statement[statement.length - 1]!.balance : 0;
  return (
    <DocumentSheet
      title={TITLES.statement}
      number={`SOA-${asOf.replaceAll('-', '')}`}
      meta={[
        { label: LABELS.statementDate, value: day(asOf) },
        { label: LABELS.paymentTerms, value: termsOf(customer) },
        ...(customer.type === 'credit' ? [{ label: LABELS.creditLimit, value: figure(creditLimit) }] : []),
        { label: LABELS.closingBalance, value: <strong>{figure(closing)}</strong> },
      ]}
      parties={[{ heading: LABELS.customer, lines: customerLines(customer) }]}
      amountInWords={closing}
      notes={{
        en: 'Please review this statement and tell us within 14 days about any entry you do not agree with.',
        ar: 'يرجى مراجعة هذا الكشف وإبلاغنا خلال 14 يوماً بأي قيد لا توافقون عليه.',
      }}
      signatures={[ACCOUNTS_OF_COMPANY]}
    >
      <DocTable
        dense
        columns={statementColumns}
        rows={statement}
        rowKey={(line, index) => `${line.invoiceId}-${line.kind}-${index}`}
        footer={
          <tr>
            <td colSpan={3} data-align="end">
              <Bi en="Totals" ar="الإجماليات" className="bi--inline" />
            </td>
            <td data-align="end">
              <strong>{figure(debit)}</strong>
            </td>
            <td data-align="end">
              <strong>{figure(credit)}</strong>
            </td>
            <td data-align="end">
              <strong>{figure(closing)}</strong>
            </td>
          </tr>
        }
      />
    </DocumentSheet>
  );
}
