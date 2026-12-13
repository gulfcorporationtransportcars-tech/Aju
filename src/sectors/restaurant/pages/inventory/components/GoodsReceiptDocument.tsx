/**
 * Goods receipt of a supplier delivery — إشعار استلام — on A4, built only from the print kit. Paper is
 * bilingual and fixed left-to-right, so nothing here follows the interface language.
 */
import { formatDate } from '@/core/date';
import { common } from '@/core/i18n/common';
import { formatAmount, type DocumentTotals } from '@/core/money';
import { Bi, DocTable, DocTotals, DocumentSheet, type BiText, type DocKeyValue, type DocTableColumn } from '@/core/print';
import type { Baisa, ISODate } from '@/core/types';
import {
  RESTOCK_PAYMENT_METHOD_LABELS,
  RESTOCK_PAYMENT_STATUS_LABELS,
  restockBalance,
  type BranchConfig,
  type Ingredient,
  type RestockInvoice,
  type RestockLine,
} from '@/sectors/restaurant/data';
import { smartQty, unitRate } from '../lib';
import { UNIT_LABELS } from '../messages';
import { staffBi } from './common';

const TITLE: BiText = { en: 'Goods Receipt', ar: 'إشعار استلام' };

const LABELS = {
  receiptDate: { en: 'Receipt date', ar: 'تاريخ الاستلام' },
  supplierInvoice: { en: 'Supplier invoice no.', ar: 'رقم فاتورة المورّد' },
  receivedBy: { en: 'Received by', ar: 'استلمها' },
  payment: { en: 'Payment', ar: 'السداد' },
  supplier: { en: 'Supplier', ar: 'المورّد' },
  receivedAt: { en: 'Received at', ar: 'مكان الاستلام' },
  kitchenStore: { en: 'Kitchen store', ar: 'مخزن المطبخ' },
  description: { en: 'Description', ar: '' },
  descriptionAr: { en: '', ar: 'الوصف' },
  qty: { en: 'Qty', ar: 'الكمية' },
  unitCost: { en: 'Unit cost', ar: 'تكلفة الوحدة' },
  expiry: { en: 'Expiry', ar: 'الانتهاء' },
  paid: { en: 'Paid', ar: 'المدفوع' },
  balance: { en: 'Balance payable', ar: 'الرصيد المستحق' },
  delivered: { en: 'Delivered by (supplier)', ar: 'سلّمها (المورّد)' },
  note: {
    en: 'Quantities were checked on delivery and put into kitchen stock. Perishable lots carry the expiry dates shown.',
    ar: 'تم فحص الكميات عند الاستلام وإدخالها إلى مخزون المطبخ. الدفعات سريعة التلف تحمل تواريخ الانتهاء المبيّنة.',
  },
} as const satisfies Record<string, BiText>;

/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (date: ISODate | undefined) => <span className="doc-num">{date ? formatDate(date, 'en', 'short') : '—'}</span>;
const figure = (value: Baisa) => <span className="doc-num">{formatAmount(value)}</span>;
const code = (value: string) => <span className="doc-num">{value}</span>;

/** The stored net, input VAT and total of the invoice in the shape the print kit takes. */
function totalsOf(invoice: RestockInvoice): DocumentTotals {
  const ratePct = invoice.net > 0 && invoice.vat > 0 ? Number(((invoice.vat * 100) / invoice.net).toFixed(1)) : 0;
  return { subtotal: invoice.net, discount: 0, taxable: invoice.net, exempt: 0, vat: invoice.vat, total: invoice.total, ratePct };
}

export interface GoodsReceiptDocumentProps {
  invoice: RestockInvoice;
  branch: BranchConfig | undefined;
  ingredients: readonly Ingredient[];
}

export function GoodsReceiptDocument({ invoice, branch, ingredients }: GoodsReceiptDocumentProps) {
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const receiver = staffBi(invoice.receivedBy);
  const paid = invoice.total - restockBalance(invoice);
  const lastPayment = invoice.payments[invoice.payments.length - 1];
  const status = RESTOCK_PAYMENT_STATUS_LABELS[invoice.paymentStatus];

  const meta: DocKeyValue[] = [
    { label: LABELS.receiptDate, value: day(invoice.date) },
    { label: LABELS.supplierInvoice, value: code(invoice.supplierInvoiceNo) },
    { label: LABELS.receivedBy, value: <Bi en={receiver.en} ar={receiver.ar} /> },
    {
      label: LABELS.payment,
      value: lastPayment ? (
        <Bi en={`${status.en}, ${RESTOCK_PAYMENT_METHOD_LABELS[lastPayment.method].en.toLowerCase()}`} ar={`${status.ar}، ${RESTOCK_PAYMENT_METHOD_LABELS[lastPayment.method].ar}`} />
      ) : (
        <Bi en={status.en} ar={status.ar} />
      ),
    },
  ];

  const columns: DocTableColumn<RestockLine>[] = [
    { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_line, index) => code(String(index + 1)), width: '8mm' },
    { key: 'en', header: LABELS.description, cell: (line) => byId.get(line.ingredientId)?.name_en ?? line.ingredientId },
    { key: 'ar', header: LABELS.descriptionAr, cell: (line) => byId.get(line.ingredientId)?.name_ar ?? line.ingredientId, align: 'end' },
    {
      key: 'qty',
      header: LABELS.qty,
      cell: (line) => {
        const ingredient = byId.get(line.ingredientId);
        const smart = smartQty(line.qty, ingredient?.unit ?? 'pcs');
        return (
          <>
            <span className="doc-num">{smart.text}</span> <Bi en={UNIT_LABELS[smart.unit].en} ar={UNIT_LABELS[smart.unit].ar} className="bi--inline" />
          </>
        );
      },
      align: 'end',
      width: '30mm',
    },
    {
      key: 'cost',
      header: LABELS.unitCost,
      cell: (line) => {
        const rate = unitRate(line.costMilli, byId.get(line.ingredientId)?.unit ?? 'pcs');
        return (
          <>
            <span className="doc-num">{rate.text}</span> / <Bi en={UNIT_LABELS[rate.per].en} ar={UNIT_LABELS[rate.per].ar} className="bi--inline" />
          </>
        );
      },
      align: 'end',
      width: '31mm',
    },
    { key: 'expiry', header: LABELS.expiry, cell: (line) => day(line.expiryDate), width: '21mm' },
    { key: 'amount', header: common.amountOmr, cell: (line) => figure(line.packCost), align: 'end', width: '22mm' },
  ];

  return (
    <DocumentSheet
      title={TITLE}
      number={invoice.number}
      status={status}
      branchId={invoice.branchId}
      meta={meta}
      parties={[
        { heading: LABELS.supplier, lines: [<Bi en={invoice.supplierName_en} ar={invoice.supplierName_ar} />] },
        {
          heading: LABELS.receivedAt,
          lines: [
            <Bi en={LABELS.kitchenStore.en} ar={LABELS.kitchenStore.ar} />,
            ...(branch ? [<Bi en={branch.name_en} ar={branch.name_ar} />, <Bi en={branch.address_en} ar={branch.address_ar} />] : []),
          ],
        },
      ]}
      totals={
        <DocTotals
          totals={totalsOf(invoice)}
          // Nothing is discounted on a delivery: with input VAT the taxable row already shows the net.
          hideSubtotal={invoice.vat > 0}
          extraRows={
            paid > 0
              ? [
                  { label: LABELS.paid, value: paid, negative: true },
                  { label: LABELS.balance, value: restockBalance(invoice), emphasis: true },
                ]
              : []
          }
        />
      }
      amountInWords={invoice.total}
      notes={LABELS.note}
      signatures={[{ caption: LABELS.receivedBy, name: <Bi en={receiver.en} ar={receiver.ar} /> }, LABELS.delivered]}
    >
      <DocTable columns={columns} rows={invoice.lines} rowKey={(line, index) => `${line.ingredientId}-${index}`} />
    </DocumentSheet>
  );
}
