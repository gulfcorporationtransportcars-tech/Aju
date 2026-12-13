/**
 * The printable statement of account of one client: invoices and payments in
 * date order with a running balance, the balance brought forward when the
 * statement covers a period, and the outstanding balance by age as of today.
 */
import type { ReactNode } from 'react';
import { COMPANY } from '@/core/company';
import { formatDate } from '@/core/date';
import { formatAmount } from '@/core/money';
import { Bi, DocKeyValues, DocSection, DocTable, DocumentSheet, type BiText, type DocTableColumn } from '@/core/print';
import type { Baisa, ISODate } from '@/core/types';
import {
  AGING_BUCKETS,
  agingBucketLabel,
  type AgingAmounts,
  type Client,
  type ClientStatement,
  type Period,
  type StatementEntry,
} from '@/sectors/logistics/data';
import { isOpenPeriod } from '../lib';
import { doc } from '../messages';

const num = (value: string | number) => <span className="doc-num">{value}</span>;
/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (value: ISODate) => num(formatDate(value, 'en', 'short'));
const figure = (value: Baisa) => num(formatAmount(value));
const blank = <span className="doc-num">—</span>;

/** Keep a document number inside a sentence on one line, left to right. */
function withNumber(text: string, number: string): ReactNode {
  const at = number ? text.indexOf(number) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      {num(number)}
      {text.slice(at + number.length)}
    </>
  );
}

function termsText(days: number): BiText {
  if (days <= 0) return { en: 'Due on receipt', ar: 'تُستحق عند الاستلام' };
  return { en: `Net ${days} days from the invoice date`, ar: `${days} يوماً من تاريخ الفاتورة` };
}

export interface StatementSheetProps {
  client: Client;
  statement: ClientStatement;
  /** The period the statement was asked for (open-ended = everything to date). */
  period: Period;
  /** What the client owes today, by age. */
  aging: AgingAmounts & { total: Baisa };
  today: ISODate;
}

/** The A4 sheet. Pure: everything it prints comes in through its props. */
export function StatementSheet({ client, statement, period, aging, today }: StatementSheetProps) {
  const open = isOpenPeriod(period);
  const periodValue: ReactNode = open ? (
    <Bi en={doc.allTransactions.en} ar={doc.allTransactions.ar} />
  ) : (
    <>
      {period.from > '0001' ? day(period.from) : blank} {num('–')} {period.to < '9999' ? day(period.to) : day(today)}
    </>
  );
  const terms = termsText(client.paymentTermsDays);

  const columns: DocTableColumn<StatementEntry>[] = [
    { key: 'date', header: doc.date, cell: (entry) => day(entry.date), width: '21mm' },
    { key: 'ref', header: doc.reference, cell: (entry) => num(entry.ref), width: '31mm' },
    { key: 'en', header: { en: doc.description.en, ar: '' }, cell: (entry) => withNumber(entry.description_en, entry.invoiceNumber) },
    { key: 'ar', header: { en: '', ar: doc.description.ar }, cell: (entry) => withNumber(entry.description_ar, entry.invoiceNumber), align: 'end' },
    { key: 'debit', header: doc.debit, cell: (entry) => (entry.debit ? figure(entry.debit) : blank), align: 'end', width: '23mm' },
    { key: 'credit', header: doc.credit, cell: (entry) => (entry.credit ? figure(entry.credit) : blank), align: 'end', width: '23mm' },
    { key: 'balance', header: doc.balance, cell: (entry) => figure(entry.balance), align: 'end', width: '24mm' },
  ];

  const totalsRow = (
    <tr>
      <td colSpan={4} style={{ fontWeight: 600 }}>
        <Bi en={doc.totals.en} ar={doc.totals.ar} />
      </td>
      <td data-align="end" style={{ fontWeight: 600 }}>
        {figure(statement.totalDebit)}
      </td>
      <td data-align="end" style={{ fontWeight: 600 }}>
        {figure(statement.totalCredit)}
      </td>
      <td data-align="end" style={{ fontWeight: 600 }}>
        {figure(statement.closing)}
      </td>
    </tr>
  );

  return (
    <DocumentSheet
      title={doc.statement}
      number={client.code}
      meta={[
        { label: doc.statementDate, value: day(today) },
        { label: doc.statementPeriod, value: periodValue },
        { label: doc.paymentTerms, value: <Bi en={terms.en} ar={terms.ar} /> },
        { label: doc.creditLimit, value: client.creditLimit > 0 ? figure(client.creditLimit) : <Bi en="No limit set" ar="بلا حد" /> },
        { label: doc.openingBalance, value: figure(statement.opening) },
        { label: doc.closingBalance, value: <strong>{figure(statement.closing)}</strong> },
      ]}
      parties={[
        {
          heading: doc.clientAccount,
          lines: [
            <Bi en={client.name_en} ar={client.name_ar} />,
            ...(client.address_en || client.address_ar ? [<Bi en={client.address_en} ar={client.address_ar} />] : []),
            ...(client.cr ? [<Bi en={`C.R. No. ${client.cr}`} ar={`س.ت ${client.cr}`} />] : []),
            ...(client.vatin ? [<Bi en={`VATIN ${client.vatin}`} ar={`رقم التعريف الضريبي ${client.vatin}`} />] : []),
          ],
        },
      ]}
      notes={{
        en: `Please settle overdue amounts by bank transfer or cheque payable to ${COMPANY.name_en}, quoting the invoice number. If this statement does not agree with your records, tell our accounts department within 14 days.`,
        ar: `يُرجى سداد المبالغ المتأخرة بتحويل بنكي أو بشيك باسم ${COMPANY.name_ar} مع ذكر رقم الفاتورة. إذا لم يتطابق هذا الكشف مع سجلاتكم فيُرجى إبلاغ قسم الحسابات خلال 14 يوماً.`,
      }}
      signatures={[doc.accounts, doc.clientConfirmation]}
    >
      {statement.entries.length > 0 ? (
        <DocTable columns={columns} rows={statement.entries} rowKey={(entry, index) => `${entry.ref}-${index}`} footer={totalsRow} dense={statement.entries.length > 14} />
      ) : (
        <p style={{ margin: '4mm 0' }}>
          <Bi en={doc.noTransactions.en} ar={doc.noTransactions.ar} />
        </p>
      )}
      <DocSection heading={{ en: `${doc.agingSummary.en} (${doc.agingAsOf.en.toLowerCase()} ${formatDate(today, 'en', 'short')})`, ar: `${doc.agingSummary.ar} (${doc.agingAsOf.ar} ${formatDate(today, 'en', 'short')})` }}>
        <DocKeyValues
          columns={3}
          items={[
            ...AGING_BUCKETS.map((bucket) => ({ label: agingBucketLabel[bucket], value: figure(aging[bucket]) })),
            { label: doc.totalOutstanding, value: <strong>{figure(aging.total)}</strong> },
          ]}
        />
      </DocSection>
    </DocumentSheet>
  );
}
