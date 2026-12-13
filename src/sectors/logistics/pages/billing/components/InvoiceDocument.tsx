/**
 * The printable freight tax invoice: a bilingual A4 sheet with the company's
 * C.R. and TIN on the letterhead, the client's name, C.R., VATIN and address
 * as they stood when the invoice was issued, one line per waybill (or the
 * contract month), totals at the VAT rate the invoice was issued with, the
 * amount in words and the payment note. A settled invoice carries the PAID
 * stamp; a void one says so.
 */
import type { ReactNode } from 'react';
import { COMPANY } from '@/core/company';
import { formatDate, formatMonth } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { formatAmount } from '@/core/money';
import { Bi, DocTable, DocTotals, DocumentSheet, PrintPreview, type BiText, type DocTableColumn, type DocTotalsExtraRow } from '@/core/print';
import type { ISODate } from '@/core/types';
import {
  getLocation,
  invoiceBalance,
  invoicePaid,
  invoiceStatusOn,
  useLogistics,
  type Contract,
  type Invoice,
  type InvoiceLine,
  type Trip,
} from '@/sectors/logistics/data';
import { useTripsById } from '../hooks';
import { formatQuantity, shortPlaceName, waybillsText } from '../lib';
import { doc } from '../messages';

const num = (value: string | number) => <span className="doc-num">{value}</span>;
/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (value: ISODate) => num(formatDate(value, 'en', 'short'));
const dash = <span className="doc-num">—</span>;

/** Keep a figure and its unit together so a row never ends with a stranded "30". */
const glue = (text: string) => text.replace(/(\d)\s(?=[^\s\d(),،]{1,6}(?:[\s),،.]|$))/gu, '$1 ');

/** Short enough to keep English and Arabic on one line of the facts grid. */
function termsText(days: number): BiText {
  if (days <= 0) return { en: 'Due on receipt', ar: 'عند الاستلام' };
  return { en: `Net ${days} days`, ar: `خلال ${days} يوماً` };
}

function stampFor(invoice: Invoice, today: ISODate): BiText | undefined {
  const status = invoiceStatusOn(invoice, today);
  if (status === 'paid') return doc.stampPaid;
  if (status === 'void') return doc.stampVoid;
  if (status === 'overdue') return doc.stampOverdue;
  if (status === 'partially_paid') return doc.stampPartlyPaid;
  return undefined;
}

/**
 * What a waybill line carried, on as few printed lines as possible: the route by its short place names, then
 * the cargo and its weight, English and Arabic side by side when they fit. The invoice line's own wording
 * ("Freight from … to … (…)") repeats the full place names and took four printed lines per waybill, which
 * pushed the totals of a seven-waybill invoice onto a page of their own.
 */
export function waybillLineText(line: Pick<InvoiceLine, 'description_en' | 'description_ar'>, trip: Trip | undefined): BiText {
  if (!trip) return { en: line.description_en, ar: line.description_ar };
  const origin = getLocation(trip.originId);
  const destination = getLocation(trip.destinationId);
  const weight = formatQuantity(trip.cargo.weightTons);
  const cargoEn = [trip.cargo.description_en || trip.cargo.description_ar, `${weight} t`].filter(Boolean).join(', ');
  const cargoAr = [trip.cargo.description_ar || trip.cargo.description_en, `${weight} طن`].filter(Boolean).join('، ');
  if (!origin || !destination) return { en: cargoEn, ar: cargoAr };
  return {
    en: `${shortPlaceName(origin.name_en)} to ${shortPlaceName(destination.name_en)}: ${cargoEn}`,
    ar: `${shortPlaceName(origin.name_ar)} إلى ${shortPlaceName(destination.name_ar)}: ${cargoAr}`,
  };
}

/** A tax invoice carries VAT; one issued while VAT was switched off is a plain invoice and must not be titled "Tax Invoice". */
export function isTaxInvoice(invoice: Pick<Invoice, 'totals'>): boolean {
  return invoice.totals.ratePct > 0;
}

export interface InvoiceSheetProps {
  invoice: Invoice;
  /** The trips behind the waybill lines, for the route column. */
  trips: ReadonlyMap<string, Trip>;
  /** The contract behind a contract invoice, for its number. */
  contract: Contract | undefined;
  today: ISODate;
}

/** The A4 sheet. Pure: everything it prints comes in through its props. */
export function InvoiceSheet({ invoice, trips, contract, today }: InvoiceSheetProps) {
  const paid = invoicePaid(invoice);
  const balance = invoiceBalance(invoice);
  const isContract = invoice.source === 'contract';

  const columns: DocTableColumn<InvoiceLine>[] = isContract
    ? [
        { key: 'no', header: doc.lineNo, cell: (_line, index) => num(index + 1), width: '8mm' },
        { key: 'en', header: { en: doc.description.en, ar: '' }, cell: (line) => glue(line.description_en) },
        { key: 'ar', header: { en: '', ar: doc.description.ar }, cell: (line) => glue(line.description_ar), align: 'end' },
        {
          key: 'month',
          header: { en: 'Month', ar: 'الشهر' },
          cell: (line) => (line.contractMonth ? <Bi stacked en={formatMonth(line.contractMonth, 'en', 'long')} ar={formatMonth(line.contractMonth, 'ar', 'long')} /> : dash),
          width: '27mm',
        },
        { key: 'amount', header: doc.amountOmr, cell: (line) => num(formatAmount(line.amount)), align: 'end', width: '24mm' },
      ]
    : [
        { key: 'no', header: doc.lineNo, cell: (_line, index) => num(index + 1), width: '7mm' },
        { key: 'waybill', header: doc.waybillNo, cell: (line) => (line.waybillNo ? num(line.waybillNo) : dash), width: '27mm' },
        {
          key: 'description',
          header: doc.routeAndCargo,
          cell: (line) => {
            const text = waybillLineText(line, line.tripId ? trips.get(line.tripId) : undefined);
            return <Bi en={glue(text.en)} ar={glue(text.ar)} />;
          },
        },
        { key: 'amount', header: doc.amountOmr, cell: (line) => num(formatAmount(line.amount)), align: 'end', width: '24mm' },
      ];

  /** The invoice number with word joiners after its hyphens, so a line of the notes never breaks inside it. */
  const wholeNumber = invoice.number.replace(/-/g, '-\u2060');
  const extraRows: DocTotalsExtraRow[] =
    invoice.status !== 'void' && paid > 0
      ? [
          { label: doc.paid, value: paid, negative: true },
          { label: doc.balanceDue, value: balance, emphasis: true },
        ]
      : [];

  const billedFor: ReactNode = isContract ? (
    <>
      <Bi en={doc.monthlyContract.en} ar={doc.monthlyContract.ar} />
      {contract ? num(contract.number) : null}
    </>
  ) : (
    <Bi en={waybillsText(invoice.lines.length, 'en')} ar={waybillsText(invoice.lines.length, 'ar')} />
  );

  const client = invoice.client;
  const terms = termsText(invoice.paymentTermsDays);
  const taxInvoice = isTaxInvoice(invoice);
  return (
    <DocumentSheet
      title={taxInvoice ? doc.taxInvoice : doc.plainInvoice}
      number={invoice.number}
      status={stampFor(invoice, today)}
      meta={[
        { label: doc.invoiceDate, value: day(invoice.date) },
        { label: doc.dueDate, value: day(invoice.dueDate) },
        { label: doc.paymentTerms, value: <Bi en={terms.en} ar={terms.ar} /> },
        { label: doc.clientAccount, value: client.code ? num(client.code) : dash },
        { label: doc.billedFor, value: billedFor },
      ]}
      parties={[
        {
          heading: doc.billTo,
          lines: [
            <Bi en={client.name_en} ar={client.name_ar} />,
            ...(client.address_en || client.address_ar ? [<Bi en={client.address_en} ar={client.address_ar} />] : []),
            ...(client.cr ? [<Bi en={`C.R. No. ${client.cr}`} ar={`س.ت ${client.cr}`} />] : []),
            <Bi en={client.vatin ? `VATIN ${client.vatin}` : 'Not registered for VAT'} ar={client.vatin ? `رقم التعريف الضريبي ${client.vatin}` : 'غير مسجل في ضريبة القيمة المضافة'} />,
          ],
        },
      ]}
      totals={<DocTotals totals={invoice.totals} extraRows={extraRows} hideSubtotal={!taxInvoice && invoice.totals.discount === 0} />}
      amountInWords={invoice.totals.total}
      notes={{
        en: `${taxInvoice ? '' : 'VAT was not charged on this invoice. '}Payment by bank transfer or cheque payable to ${COMPANY.name_en}. Please quote invoice ${wholeNumber} with your payment. Freight is carried under the company’s standard conditions of carriage.`,
        ar: `${taxInvoice ? '' : 'لم تُحتسب ضريبة القيمة المضافة على هذه الفاتورة. '}السداد بتحويل بنكي أو بشيك باسم ${COMPANY.name_ar}، مع ذكر رقم الفاتورة \u2066${wholeNumber}\u2069 عند السداد. تُنقل البضائع وفق شروط النقل المعتمدة لدى الشركة.`,
      }}
      qr={{
        value: `${COMPANY.name_en}|TIN ${COMPANY.tin}|${invoice.number}|${invoice.date}|Total OMR ${formatAmount(invoice.totals.total)}|VAT OMR ${formatAmount(invoice.totals.vat)}`,
        caption: doc.verification,
      }}
      signatures={[doc.preparedBy, doc.approvedBy, doc.receivedByCustomer]}
    >
      <DocTable columns={columns} rows={invoice.lines} rowKey={(line) => line.id} dense={invoice.lines.length > 4} />
    </DocumentSheet>
  );
}

/** Print preview of a tax invoice, joined to the trips and contract it bills. */
export function InvoicePrintPreview({ invoice, open, onClose, today }: { invoice: Invoice; open: boolean; onClose: () => void; today: ISODate }) {
  const { tr } = useI18n();
  const trips = useTripsById();
  const contract = useLogistics((state) => (invoice.contractId ? state.contracts.find((item) => item.id === invoice.contractId) : undefined));
  return (
    <PrintPreview open={open} onClose={onClose} title={`${isTaxInvoice(invoice) ? tr(common.taxInvoice) : tr(doc.plainInvoice)} ${invoice.number}`} fileName={invoice.number}>
      <InvoiceSheet invoice={invoice} trips={trips} contract={contract} today={today} />
    </PrintPreview>
  );
}
