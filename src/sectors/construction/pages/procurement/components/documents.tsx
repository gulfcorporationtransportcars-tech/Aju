/**
 * Printable procurement documents, built only from the print kit: the purchase order the company sends to a
 * supplier (its LPO), the goods received note and the supplier account statement.
 *
 * Paper is bilingual and fixed left-to-right, so nothing here follows the interface language.
 */
import type { ReactNode } from 'react';
import { findUser } from '@/core/auth';
import { COMPANY, HQ_BRANCH_ID, getBranch } from '@/core/company';
import { arabicDays, formatDate, formatNumber } from '@/core/date';
import { common } from '@/core/i18n/common';
import { formatAmount, percentOf, type DocumentTotals } from '@/core/money';
import { getVatConfig } from '@/core/settings';
import { Bi, DocTable, DocTotals, DocumentSheet, type BiText, type DocKeyValue, type DocTableColumn } from '@/core/print';
import type { Baisa, ISODate } from '@/core/types';
import {
  paymentMethodLabels,
  purchaseOrderStatusLabels,
  unitLabels,
  type Grn,
  type GrnLine,
  type PurchaseOrder,
  type PurchaseOrderLine,
  type Supplier,
  type SupplierBill,
  type Unit,
} from '@/sectors/construction/data';
import { billBalance, poDisplayStatus } from '../lib';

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
  purchaseOrder: { en: 'Purchase Order', ar: 'أمر شراء' },
  grn: { en: 'Goods Received Note', ar: 'إشعار استلام بضاعة' },
  statement: { en: 'Supplier Statement of Account', ar: 'كشف حساب مورّد' },
} as const satisfies Record<string, BiText>;

const LABELS = {
  orderDate: { en: 'Order date', ar: 'تاريخ الأمر' },
  expected: { en: 'Delivery required by', ar: 'التوريد مطلوب قبل' },
  paymentTerms: { en: 'Payment terms', ar: 'شروط السداد' },
  preparedBy: { en: 'Prepared by', ar: 'أعدّه' },
  approvedBy: { en: 'Approved by', ar: 'اعتمده' },
  supplier: { en: 'Supplier', ar: 'المورّد' },
  deliverTo: { en: 'Deliver to', ar: 'التوريد إلى' },
  receivedAt: { en: 'Received at', ar: 'مكان الاستلام' },
  receiptDate: { en: 'Receipt date', ar: 'تاريخ الاستلام' },
  purchaseOrder: { en: 'Purchase order', ar: 'أمر الشراء' },
  supplierInvoice: { en: 'Supplier invoice no.', ar: 'رقم فاتورة المورّد' },
  bill: { en: 'Supplier bill', ar: 'فاتورة المورّد' },
  receivedBy: { en: 'Received by', ar: 'استلمها' },
  statementDate: { en: 'Statement date', ar: 'تاريخ الكشف' },
  closingBalance: { en: 'Balance payable (OMR)', ar: 'الرصيد المستحق (ر.ع.)' },
} as const satisfies Record<string, BiText>;

const STAMPS = {
  draft: { en: 'DRAFT', ar: 'مسودة' },
  rejected: { en: 'REJECTED', ar: 'مرفوض' },
} as const satisfies Record<string, BiText>;

const WAREHOUSE: BiText = { en: 'Building materials warehouse', ar: 'مستودع مواد البناء' };

const cashTerms: BiText = { en: 'Payment on delivery', ar: 'الدفع عند التوريد' };
const termsOf = (supplier: Supplier | undefined): ReactNode =>
  supplier && supplier.paymentTermsDays > 0 ? (
    <Bi en={`Net ${supplier.paymentTermsDays} days`} ar={`${arabicDays(supplier.paymentTermsDays)} من تاريخ الفاتورة`} />
  ) : (
    <Bi en={cashTerms.en} ar={cashTerms.ar} />
  );

/** A staff member's name in both languages, from the employee id stored on the document. */
function staff(employeeId: string | undefined): ReactNode {
  const user = findUser(employeeId);
  return user ? <Bi en={user.name_en} ar={user.name_ar} /> : code(employeeId ?? '—');
}

/** Name, address, C.R. / VATIN and contact of the supplier — the lines of a party block. */
function supplierLines(supplier: Supplier | undefined): ReactNode[] {
  if (!supplier) return [];
  const lines: ReactNode[] = [<Bi en={supplier.name_en} ar={supplier.name_ar} />];
  if (supplier.address_en || supplier.address_ar) lines.push(<Bi en={supplier.address_en} ar={supplier.address_ar} />);
  if (supplier.cr || supplier.vatin) {
    const en = [supplier.cr ? `C.R. No. ${supplier.cr}` : '', supplier.vatin ? `VATIN ${supplier.vatin}` : ''].filter(Boolean).join(', ');
    const ar = [supplier.cr ? `س.ت ${supplier.cr}` : '', supplier.vatin ? `رقم التعريف الضريبي ${LRM}${supplier.vatin}` : '']
      .filter(Boolean)
      .join('، ');
    lines.push(<Bi en={en} ar={ar} />);
  }
  if (supplier.phone) lines.push(<Bi en={`Tel. ${supplier.phone}`} ar={`هاتف ${LRM}${supplier.phone}`} />);
  // The contact person, typed in one language, prints once on that language's side.
  if (supplier.contactName) {
    const arabic = /[\u0600-\u06FF]/.test(supplier.contactName);
    lines.push(
      <span dir={arabic ? 'rtl' : 'ltr'} className="block text-start">
        {arabic ? `عناية: ${supplier.contactName}` : `Attn. ${supplier.contactName}`}
      </span>,
    );
  }
  if (supplier.email) lines.push(code(supplier.email));
  return lines;
}

/** The company's receiving point, as a party block. */
function warehouseLines(): ReactNode[] {
  const branch = getBranch(HQ_BRANCH_ID);
  return [
    <Bi en={COMPANY.name_en} ar={COMPANY.name_ar} />,
    <Bi en={WAREHOUSE.en} ar={WAREHOUSE.ar} />,
    <Bi en={branch?.address_en ?? COMPANY.hq.address_en} ar={branch?.address_ar ?? COMPANY.hq.address_ar} />,
    <Bi en={`Tel. ${COMPANY.phone}`} ar={`هاتف ${LRM}${COMPANY.phone}`} />,
  ];
}

/**
 * Totals of a purchase document in the shape the print kit takes: its net, input VAT and total, and the rate
 * stored on it when it was created (0 for a supplier that is not VAT-registered). A document saved before the
 * rate was stored takes the configured rate when that reproduces its VAT to the baisa, else the company rate
 * that does — never a rate worked out from rounded amounts.
 */
function purchaseDocTotals(doc: { vatRatePct?: number }, net: Baisa, vat: Baisa, total: Baisa): DocumentTotals {
  const candidates = [getVatConfig().ratePct, COMPANY.defaultVatPct];
  const ratePct = doc.vatRatePct ?? (vat === 0 ? 0 : (candidates.find((rate) => rate > 0 && percentOf(net, rate) === vat) ?? getVatConfig().ratePct));
  return { subtotal: net, discount: 0, taxable: net, exempt: 0, vat, total, ratePct };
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

type CostedLine = Pick<PurchaseOrderLine, 'skuCode' | 'name_en' | 'name_ar' | 'qty' | 'unit' | 'unitCost' | 'amount'>;

/** Columns of a costed document: #, description in both languages (SKU code under the English), qty, unit, cost, amount. */
function costedColumns<T extends CostedLine>(qtyHeader: BiText): DocTableColumn<T>[] {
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
    { key: 'qty', header: qtyHeader, cell: (line) => count(line.qty), align: 'end', width: '19mm' },
    { key: 'unit', header: common.unit, cell: (line) => unitOf(line.unit), width: '19mm' },
    { key: 'cost', header: { en: 'Unit cost', ar: 'تكلفة الوحدة' }, cell: (line) => figure(line.unitCost), align: 'end', width: '21mm' },
    { key: 'amount', header: common.amountOmr, cell: (line) => figure(line.amount), align: 'end', width: '24mm' },
  ];
}

/* ------------------------------ purchase order ----------------------------- */

function poStamp(order: PurchaseOrder): BiText | undefined {
  const status = poDisplayStatus(order);
  if (status === 'draft') return STAMPS.draft;
  if (status === 'rejected') return STAMPS.rejected;
  if (status === 'pending_approval' || status === 'cancelled') return purchaseOrderStatusLabels[status];
  return undefined;
}

/** The company's purchase order to a supplier (its LPO): what is ordered, at what cost, to be delivered by when. */
export function PurchaseOrderDocument({ order, supplier }: { order: PurchaseOrder; supplier: Supplier | undefined }) {
  const meta: DocKeyValue[] = [
    { label: LABELS.orderDate, value: day(order.date) },
    { label: LABELS.expected, value: day(order.expectedDate) },
    { label: LABELS.paymentTerms, value: termsOf(supplier) },
    { label: LABELS.preparedBy, value: staff(order.createdBy) },
    ...(order.approvedBy ? [{ label: LABELS.approvedBy, value: staff(order.approvedBy) }] : []),
  ];
  return (
    <DocumentSheet
      title={TITLES.purchaseOrder}
      number={order.number}
      status={poStamp(order)}
      meta={meta}
      parties={[
        { heading: LABELS.supplier, lines: supplierLines(supplier) },
        { heading: LABELS.deliverTo, lines: warehouseLines() },
      ]}
      totals={<DocTotals totals={purchaseDocTotals(order, order.subtotal, order.vat, order.total)} />}
      amountInWords={order.total}
      notes={
        <>
          {notesOf(order.notes)}
          <p>
            <Bi
              en="Quote this purchase order number on every delivery note and invoice. Goods are accepted after counting and inspection at our warehouse."
              ar="يُذكر رقم أمر الشراء هذا في كل إشعار تسليم وفاتورة. تُقبل البضاعة بعد العدّ والفحص في مستودعنا."
            />
          </p>
        </>
      }
      signatures={[
        { en: 'Prepared by, Procurement', ar: 'أعدّه: المشتريات' },
        { en: 'Approved by, Division Manager', ar: 'اعتمده: مدير القطاع' },
        { en: 'Supplier acceptance, signature and stamp', ar: 'قبول المورّد: التوقيع والختم' },
      ]}
    >
      <DocTable columns={costedColumns<PurchaseOrderLine>({ en: 'Qty', ar: 'الكمية' })} rows={order.lines} rowKey={(line) => line.id} />
    </DocumentSheet>
  );
}

/* --------------------------- goods received note --------------------------- */

/** Goods received note: what arrived against a purchase order, at the order's cost, with the supplier's invoice number. */
export function GrnDocument({
  grn,
  supplier,
  order,
  bill,
}: {
  grn: Grn;
  supplier: Supplier | undefined;
  order: PurchaseOrder | undefined;
  bill: SupplierBill | undefined;
}) {
  return (
    <DocumentSheet
      title={TITLES.grn}
      number={grn.number}
      meta={[
        { label: LABELS.receiptDate, value: day(grn.date) },
        { label: LABELS.purchaseOrder, value: code(order?.number ?? '—') },
        { label: LABELS.supplierInvoice, value: code(grn.supplierInvoiceNo) },
        { label: LABELS.bill, value: code(bill?.number ?? '—') },
        { label: common.dueDate, value: day(bill?.dueDate) },
        { label: LABELS.receivedBy, value: staff(grn.receivedBy) },
      ]}
      parties={[
        { heading: LABELS.supplier, lines: supplierLines(supplier) },
        { heading: LABELS.receivedAt, lines: warehouseLines().slice(0, 3) },
      ]}
      totals={<DocTotals totals={purchaseDocTotals(grn, grn.net, grn.vat, grn.total)} />}
      amountInWords={grn.total}
      notes={
        grn.notes
          ? notesOf(grn.notes)
          : {
              en: 'Quantities counted and received into stock in good condition, except as noted.',
              ar: 'عُدّت الكميات وأُدخلت المخزون بحالة جيدة، عدا ما دُوّن خلاف ذلك.',
            }
      }
      signatures={[
        { en: 'Storekeeper', ar: 'أمين المستودع' },
        { en: 'Delivered by, supplier’s driver', ar: 'سلّمها: سائق المورّد' },
        { en: 'Checked by, Procurement', ar: 'راجعها: المشتريات' },
      ]}
    >
      <DocTable columns={costedColumns<GrnLine>({ en: 'Qty received', ar: 'الكمية المستلمة' })} rows={grn.lines} rowKey={(line) => line.orderLineId} />
    </DocumentSheet>
  );
}

/* ---------------------------- supplier statement --------------------------- */

const statementColumns: readonly DocTableColumn<SupplierBill>[] = [
  { key: 'bill', header: { en: 'Bill no.', ar: 'رقم الفاتورة' }, cell: (bill) => code(bill.number) },
  { key: 'invoice', header: LABELS.supplierInvoice, cell: (bill) => code(bill.supplierInvoiceNo) },
  { key: 'date', header: { en: 'Date', ar: 'التاريخ' }, cell: (bill) => day(bill.date), width: '22mm' },
  { key: 'due', header: common.dueDate, cell: (bill) => day(bill.dueDate), width: '22mm' },
  { key: 'total', header: { en: 'Total', ar: 'الإجمالي' }, cell: (bill) => figure(bill.total), align: 'end', width: '23mm' },
  { key: 'paid', header: { en: 'Paid', ar: 'المدفوع' }, cell: (bill) => figure(bill.paidAmount), align: 'end', width: '23mm' },
  { key: 'balance', header: { en: 'Balance', ar: 'الرصيد' }, cell: (bill) => figure(billBalance(bill)), align: 'end', width: '23mm' },
];

/** What the company owes a supplier: its open bills with what was paid against each, for reconciling with the supplier's own statement. */
export function SupplierStatementDocument({
  supplier,
  bills,
  asOf,
}: {
  supplier: Supplier;
  /** Open bills of the supplier, oldest first. */
  bills: readonly SupplierBill[];
  asOf: ISODate;
}) {
  const total = bills.reduce((sum, bill) => sum + bill.total, 0);
  const paid = bills.reduce((sum, bill) => sum + bill.paidAmount, 0);
  const lastPayment = bills
    .flatMap((bill) => bill.payments)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  return (
    <DocumentSheet
      title={TITLES.statement}
      number={`SSA-${asOf.replaceAll('-', '')}`}
      meta={[
        { label: LABELS.statementDate, value: day(asOf) },
        { label: LABELS.paymentTerms, value: termsOf(supplier) },
        ...(lastPayment
          ? [
              {
                label: { en: 'Last payment', ar: 'آخر دفعة' },
                value: (
                  <>
                    {figure(lastPayment.amount)} <Bi en={paymentMethodLabels[lastPayment.method].en} ar={paymentMethodLabels[lastPayment.method].ar} className="bi--inline" />
                  </>
                ),
              },
            ]
          : []),
        { label: LABELS.closingBalance, value: <strong>{figure(total - paid)}</strong> },
      ]}
      parties={[{ heading: LABELS.supplier, lines: supplierLines(supplier) }]}
      amountInWords={total - paid}
      notes={{
        en: 'Open bills only. Please tell us within 14 days about any bill or payment that does not agree with your records.',
        ar: 'الفواتير المفتوحة فقط. يرجى إبلاغنا خلال 14 يوماً بأي فاتورة أو دفعة لا تطابق سجلاتكم.',
      }}
      signatures={[{ en: `Accounts, ${COMPANY.name_en}`, ar: `الحسابات: ${COMPANY.name_ar}` }]}
    >
      <DocTable
        dense
        columns={statementColumns}
        rows={bills}
        rowKey={(bill) => bill.id}
        footer={
          <tr>
            <td colSpan={4} data-align="end">
              <Bi en="Totals" ar="الإجماليات" className="bi--inline" />
            </td>
            <td data-align="end">
              <strong>{figure(total)}</strong>
            </td>
            <td data-align="end">
              <strong>{figure(paid)}</strong>
            </td>
            <td data-align="end">
              <strong>{figure(total - paid)}</strong>
            </td>
          </tr>
        }
      />
    </DocumentSheet>
  );
}
