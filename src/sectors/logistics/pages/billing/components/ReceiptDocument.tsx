/**
 * The printable payment receipt: a bilingual A4 sheet for one payment against
 * a freight invoice, with the company's C.R. and TIN on the letterhead, the
 * receipt number the store issued, the client as invoiced, how and when it was
 * paid, the amount in figures and in words, the invoice it settles and the
 * balance left on that invoice after it. A reversed payment prints its receipt
 * with a "Reversed" stamp.
 */
import { formatDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { formatAmount } from '@/core/money';
import { Bi, DocKeyValues, DocSection, DocTotals, DocumentSheet, PrintPreview } from '@/core/print';
import type { Baisa, ISODate } from '@/core/types';
import { paymentMethod, type Invoice, type Payment } from '@/sectors/logistics/data';
import { doc } from '../messages';
import { isTaxInvoice } from './InvoiceDocument';

const num = (value: string | number) => <span className="doc-num">{value}</span>;
const day = (value: ISODate) => num(formatDate(value, 'en', 'short'));

/** What the invoice still owed just after this payment (later payments and reversed ones aside). */
export function balanceAfterPayment(invoice: Pick<Invoice, 'payments' | 'totals'>, paymentId: string): Baisa {
  let paid = 0;
  for (const payment of invoice.payments) {
    if (!payment.reversedAt || payment.id === paymentId) paid += payment.amount;
    if (payment.id === paymentId) break;
  }
  return Math.max(0, invoice.totals.total - paid);
}

export interface ReceiptSheetProps {
  invoice: Invoice;
  payment: Payment;
}

/** The A4 sheet. Pure: everything it prints comes in through its props. */
export function ReceiptSheet({ invoice, payment }: ReceiptSheetProps) {
  const client = invoice.client;
  const method = paymentMethod[payment.method];
  const balance = balanceAfterPayment(invoice, payment.id);
  const invoiceTitle = isTaxInvoice(invoice) ? doc.taxInvoice : doc.plainInvoice;
  return (
    <DocumentSheet
      title={doc.receipt}
      number={payment.receiptNo}
      status={payment.reversedAt ? doc.stampReversed : undefined}
      meta={[
        { label: doc.receiptDate, value: day(payment.date) },
        { label: doc.paymentMethod, value: <Bi en={method.en} ar={method.ar} /> },
        { label: doc.reference, value: payment.reference ? <span dir="auto">{payment.reference}</span> : num('—') },
        { label: doc.clientAccount, value: client.code ? num(client.code) : num('—') },
      ]}
      parties={[
        {
          heading: doc.receivedFrom,
          lines: [
            <Bi en={client.name_en} ar={client.name_ar} />,
            ...(client.address_en || client.address_ar ? [<Bi en={client.address_en} ar={client.address_ar} />] : []),
            ...(client.cr ? [<Bi en={`C.R. No. ${client.cr}`} ar={`س.ت ${client.cr}`} />] : []),
            ...(client.vatin ? [<Bi en={`VATIN ${client.vatin}`} ar={`رقم التعريف الضريبي ${client.vatin}`} />] : []),
          ],
        },
      ]}
      totals={
        <DocTotals
          hideSubtotal
          totals={{ subtotal: payment.amount, discount: 0, taxable: 0, exempt: payment.amount, vat: 0, total: payment.amount, ratePct: 0 }}
          totalLabel={doc.amountReceived}
          extraRows={payment.reversedAt ? [] : [{ label: doc.balanceAfter, value: balance, emphasis: true }]}
        />
      }
      amountInWords={payment.amount}
      notes={
        payment.method === 'cheque'
          ? { en: 'Received by cheque: this receipt is valid once the cheque is cleared.', ar: 'استُلم المبلغ بشيك: يسري هذا الإيصال بعد صرف الشيك.' }
          : undefined
      }
      signatures={[doc.receivedForCompany, doc.paidBy]}
    >
      <DocSection heading={doc.receivedAgainst}>
        <DocKeyValues
          columns={4}
          items={[
            { label: invoiceTitle, value: num(invoice.number) },
            { label: doc.invoiceDate, value: day(invoice.date) },
            { label: doc.invoiceTotal, value: num(formatAmount(invoice.totals.total)) },
            { label: doc.thisReceipt, value: num(formatAmount(payment.amount)) },
          ]}
        />
      </DocSection>
    </DocumentSheet>
  );
}

/** Print preview of a payment receipt. */
export function ReceiptPrintPreview({ invoice, payment, open, onClose }: { invoice: Invoice; payment: Payment; open: boolean; onClose: () => void }) {
  const { tr } = useI18n();
  return (
    <PrintPreview open={open} onClose={onClose} title={`${tr(doc.receipt)} ${payment.receiptNo}`} fileName={payment.receiptNo}>
      <ReceiptSheet invoice={invoice} payment={payment} />
    </PrintPreview>
  );
}
