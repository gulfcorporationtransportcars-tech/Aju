/** Tax invoices register of the sales hub (wholesale and counter): status, due date, paid, balance, quick payment. */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HandCoins, ReceiptText } from 'lucide-react';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Button, DataTable, EmptyState, Money, Select, type Column } from '@/core/ui';
import {
  invoiceBalance,
  invoiceDisplayStatus,
  invoiceKindLabels,
  invoiceStatusLabels,
  vocab,
  type Customer,
  type InvoiceKind,
  type InvoiceStatus,
  type SalesInvoice,
} from '@/sectors/construction/data';
import { InvoiceBadge, InvoiceKindBadge } from '../components/badges';
import { csvAmount, customerSearchText } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  search: { en: 'Search by number or customer', ar: 'ابحث بالرقم أو اسم العميل' },
  kind: { en: 'Sale type', ar: 'نوع البيع' },
  allKinds: { en: 'Wholesale and counter', ar: 'الجملة والمعرض' },
  filterKind: { en: 'Filter by sale type', ar: 'تصفية حسب نوع البيع' },
  emptyTitle: { en: 'No invoices yet', ar: 'لا توجد فواتير بعد' },
  emptyBody: { en: 'Invoices appear here when an order is invoiced or a counter sale is completed.', ar: 'تظهر الفواتير هنا عند فوترة أمر بيع أو إتمام بيع من المعرض.' },
  noneMatch: { en: 'No invoices match these filters', ar: 'لا توجد فواتير مطابقة لهذه التصفية' },
});

type DisplayStatus = InvoiceStatus | 'overdue';
const STATUSES: readonly DisplayStatus[] = ['unpaid', 'partially_paid', 'overdue', 'paid', 'void'];

export interface InvoicesRegisterProps {
  invoices: readonly SalesInvoice[];
  customers: ReadonlyMap<string, Customer>;
  canSell: boolean;
  onPay: (invoice: SalesInvoice) => void;
}

export function InvoicesRegister({ invoices, customers, canSell, onPay }: InvoicesRegisterProps) {
  const { tr, L, date } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [kind, setKind] = useState<InvoiceKind | ''>('');
  const [status, setStatus] = useState<DisplayStatus | ''>('');
  const today = todayISO();

  const rows = useMemo(
    () =>
      invoices.filter(
        (invoice) => (!kind || invoice.kind === kind) && (!status || invoiceDisplayStatus(invoice, today) === status),
      ),
    [invoices, kind, status, today],
  );
  const live = rows.filter((invoice) => invoice.status !== 'void');
  const sum = (pick: (invoice: SalesInvoice) => number) => live.reduce((total, invoice) => total + pick(invoice), 0);

  const buyerOf = (invoice: SalesInvoice): string => {
    const customer = customers.get(invoice.customerId);
    if (customer?.walkIn && invoice.buyerName) return invoice.buyerName;
    return L(customer);
  };

  const columns: Column<SalesInvoice>[] = [
    {
      key: 'number',
      header: tr(common.number),
      cell: (row) => (
        <Link to={path(`sales/invoices/${row.id}`)} className="num font-medium text-accent-ink hover:underline">
          {row.number}
        </Link>
      ),
      sortValue: (row) => row.number,
    },
    { key: 'date', header: tr(common.date), cell: (row) => <span className="tabular whitespace-nowrap">{date(row.date)}</span>, sortValue: (row) => row.date },
    { key: 'kind', header: tr(t.kind), cell: (row) => <InvoiceKindBadge kind={row.kind} size="sm" />, sortValue: (row) => row.kind, hideBelow: 'lg' },
    {
      key: 'customer',
      header: tr(common.customer),
      cell: (row) => <span className="block max-w-56 truncate">{buyerOf(row)}</span>,
      sortValue: (row) => buyerOf(row),
    },
    {
      key: 'due',
      header: tr(common.dueDate),
      cell: (row) =>
        row.paymentType === 'credit' ? (
          <span className="tabular whitespace-nowrap">{date(row.dueDate)}</span>
        ) : (
          <span className="text-ink-2">{tr(m.cashInvoice)}</span>
        ),
      sortValue: (row) => row.dueDate,
      hideBelow: 'md',
    },
    { key: 'status', header: tr(common.status), cell: (row) => <InvoiceBadge invoice={row} size="sm" />, sortValue: (row) => invoiceDisplayStatus(row, today) },
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      cell: (row) => <Money value={row.totals.total} plain className={row.status === 'void' ? 'text-ink-3 line-through' : undefined} />,
      sortValue: (row) => row.totals.total,
      footer: <Money value={sum((invoice) => invoice.totals.total)} plain />,
    },
    {
      key: 'paid',
      header: tr(m.paidOmr),
      align: 'end',
      cell: (row) => <Money value={row.paidAmount} plain />,
      sortValue: (row) => row.paidAmount,
      footer: <Money value={sum((invoice) => invoice.paidAmount)} plain />,
      hideBelow: 'lg',
    },
    {
      key: 'balance',
      header: tr(m.balanceOmr),
      align: 'end',
      cell: (row) => {
        const balance = invoiceBalance(row);
        return balance > 0 ? <Money value={balance} plain strong /> : <span className="text-ink-3">—</span>;
      },
      sortValue: (row) => invoiceBalance(row),
      footer: <Money value={sum(invoiceBalance)} plain />,
      hideBelow: 'sm',
    },
    ...(canSell
      ? [
          {
            key: 'action',
            header: tr(m.nextAction),
            cell: (row: SalesInvoice) =>
              invoiceBalance(row) > 0 ? (
                <Button size="sm" variant="outline" icon={HandCoins} onClick={() => onPay(row)}>
                  {tr(m.recordPayment)}
                </Button>
              ) : (
                <span className="text-ink-3">—</span>
              ),
          } satisfies Column<SalesInvoice>,
        ]
      : []),
  ];

  return (
    <DataTable
      bare
      caption={tr(vocab.invoices)}
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      onRowClick={(row) => navigate(path(`sales/invoices/${row.id}`))}
      initialSort={{ key: 'number', dir: 'desc' }}
      search={{ placeholder: tr(t.search), text: (row) => `${row.number} ${row.buyerName ?? ''} ${customerSearchText(customers.get(row.customerId))}` }}
      toolbar={
        <>
          <Select
            className="w-full sm:w-52"
            aria-label={tr(t.filterKind)}
            value={kind}
            onChange={(value) => setKind(value as InvoiceKind | '')}
            options={[
              { value: '', label: tr(t.allKinds) },
              { value: 'order', label: tr(invoiceKindLabels.order) },
              { value: 'counter', label: tr(invoiceKindLabels.counter) },
            ]}
          />
          <Select
            className="w-full sm:w-44"
            aria-label={tr(m.filterStatus)}
            value={status}
            onChange={(value) => setStatus(value as DisplayStatus | '')}
            options={[{ value: '', label: tr(m.allStatuses) }, ...STATUSES.map((value) => ({ value, label: tr(invoiceStatusLabels[value]) }))]}
          />
        </>
      }
      csv={{
        filename: 'tax-invoices.csv',
        headers: [
          tr(common.number),
          tr(common.date),
          tr(t.kind),
          tr(common.customer),
          tr(m.paymentType),
          tr(common.dueDate),
          tr(common.status),
          tr(m.totalOmr),
          tr(m.paidOmr),
          tr(m.balanceOmr),
        ],
        row: (row) => [
          row.number,
          row.date,
          tr(invoiceKindLabels[row.kind]),
          buyerOf(row),
          tr(row.paymentType === 'credit' ? m.creditInvoice : m.cashInvoice),
          row.dueDate,
          tr(invoiceStatusLabels[invoiceDisplayStatus(row, today)]),
          csvAmount(row.totals.total),
          csvAmount(row.paidAmount),
          csvAmount(invoiceBalance(row)),
        ],
      }}
      empty={
        invoices.length === 0 ? (
          <EmptyState icon={ReceiptText} title={tr(t.emptyTitle)} description={tr(t.emptyBody)} />
        ) : (
          <EmptyState title={tr(t.noneMatch)} />
        )
      }
    />
  );
}
