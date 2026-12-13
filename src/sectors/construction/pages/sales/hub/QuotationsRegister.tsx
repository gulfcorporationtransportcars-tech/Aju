/** Quotations register of the sales hub: status, customer, validity, value and the next step as a row button. */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileCheck2, FilePlus2, Send } from 'lucide-react';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Button, DataTable, EmptyState, ExpiryBadge, LinkButton, Money, Select, useToast, type Column } from '@/core/ui';
import {
  errorMessage,
  quotationStatus,
  quotationStatusLabels,
  sendQuotation,
  vocab,
  type Customer,
  type Quotation,
  type QuotationStatus,
  type SalesOrder,
} from '@/sectors/construction/data';
import { QuotationBadge } from '../components/badges';
import { csvAmount, customerSearchText } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  search: { en: 'Search by number or customer', ar: 'ابحث بالرقم أو اسم العميل' },
  emptyTitle: { en: 'No quotations yet', ar: 'لا توجد عروض أسعار بعد' },
  emptyBody: { en: 'Price a customer’s enquiry and send it in a minute.', ar: 'سعّر طلب العميل وأرسله خلال دقيقة.' },
  noneInStatus: { en: 'No quotations in this status', ar: 'لا توجد عروض أسعار بهذه الحالة' },
});

const STATUSES: readonly QuotationStatus[] = ['draft', 'sent', 'accepted', 'rejected', 'expired'];

export interface QuotationsRegisterProps {
  quotations: readonly Quotation[];
  customers: ReadonlyMap<string, Customer>;
  orders: ReadonlyMap<string, SalesOrder>;
  onAccept: (quotation: Quotation) => void;
}

export function QuotationsRegister({ quotations, customers, orders, onAccept }: QuotationsRegisterProps) {
  const { tr, L, date } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const [status, setStatus] = useState<QuotationStatus | ''>('');
  const today = todayISO();

  const rows = useMemo(
    () => (status ? quotations.filter((quotation) => quotationStatus(quotation, today) === status) : quotations),
    [quotations, status, today],
  );

  const isDead = (quotation: Quotation) => {
    const current = quotationStatus(quotation, today);
    return current === 'rejected' || current === 'expired';
  };

  const send = (quotation: Quotation) => {
    const result = sendQuotation(quotation.id);
    if (result.ok) toast.success(tr(m.quotationSent, { number: quotation.number }));
    else toast.error(tr(errorMessage(result.error)));
  };

  const columns: Column<Quotation>[] = [
    {
      key: 'number',
      header: tr(common.number),
      cell: (row) => (
        <Link to={path(`sales/quotations/${row.id}`)} className="num font-medium text-accent-ink hover:underline">
          {row.number}
        </Link>
      ),
      sortValue: (row) => row.number,
    },
    { key: 'date', hideBelowWidth: 1024, header: tr(common.date), cell: (row) => <span className="tabular whitespace-nowrap">{date(row.date)}</span>, sortValue: (row) => row.date },
    {
      key: 'customer',
      header: tr(common.customer),
      cell: (row) => <span className="block max-w-64 truncate">{L(customers.get(row.customerId))}</span>,
      sortValue: (row) => L(customers.get(row.customerId)),
    },
    {
      key: 'validUntil',
      header: tr(vocab.validUntil),
      cell: (row) =>
        row.status === 'draft' || row.status === 'sent' ? (
          <ExpiryBadge date={row.validUntil} showDate warnDays={7} criticalDays={2} size="sm" />
        ) : (
          <span className="tabular whitespace-nowrap text-ink-2">{date(row.validUntil)}</span>
        ),
      sortValue: (row) => row.validUntil,
      hideBelow: 'md',
    },
    { key: 'status', header: tr(common.status), cell: (row) => <QuotationBadge quotation={row} size="sm" />, sortValue: (row) => quotationStatus(row, today) },
    { key: 'lines', hideBelowWidth: 1024, header: tr(m.lines), align: 'end', cell: (row) => <span className="num">{row.lines.length}</span>, sortValue: (row) => row.lines.length, hideBelow: 'lg' },
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      // Rejected and expired quotations are dead: struck through and left out of the total, as the orders and
      // invoices registers leave out cancelled orders and void invoices.
      cell: (row) => <Money value={row.totals.total} plain className={isDead(row) ? 'text-ink-3 line-through' : undefined} />,
      sortValue: (row) => row.totals.total,
      footer: (visible) => <Money value={visible.reduce((sum, quotation) => sum + (isDead(quotation) ? 0 : quotation.totals.total), 0)} plain />,
    },
    {
      key: 'action',
      header: tr(m.nextAction),
      cell: (row) => {
        const live = quotationStatus(row, today);
        if (live === 'draft') {
          return (
            <Button size="sm" icon={Send} onClick={() => send(row)}>
              {tr(m.send)}
            </Button>
          );
        }
        if (live === 'sent') {
          return (
            <Button size="sm" variant="outline" icon={FileCheck2} onClick={() => onAccept(row)}>
              {tr(m.acceptWithLpo)}
            </Button>
          );
        }
        const order = row.salesOrderId ? orders.get(row.salesOrderId) : undefined;
        if (order) {
          return (
            <Link to={path(`sales/orders/${order.id}`)} className="num text-accent-ink hover:underline">
              {order.number}
            </Link>
          );
        }
        return <span className="text-ink-3">—</span>;
      },
    },
  ];

  return (
    <DataTable
      bare
      caption={tr(vocab.quotations)}
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      onRowClick={(row) => navigate(path(`sales/quotations/${row.id}`))}
      initialSort={{ key: 'number', dir: 'desc' }}
      search={{ placeholder: tr(t.search), text: (row) => `${row.number} ${customerSearchText(customers.get(row.customerId))}` }}
      toolbar={
        <Select
          className="w-full sm:w-48"
          aria-label={tr(m.filterStatus)}
          value={status}
          onChange={(value) => setStatus(value as QuotationStatus | '')}
          options={[{ value: '', label: tr(m.allStatuses) }, ...STATUSES.map((value) => ({ value, label: tr(quotationStatusLabels[value]) }))]}
        />
      }
      csv={{
        filename: 'quotations.csv',
        headers: [tr(common.number), tr(common.date), tr(common.customer), tr(vocab.validUntil), tr(common.status), tr(m.totalOmr)],
        row: (row) => [
          row.number,
          row.date,
          L(customers.get(row.customerId)),
          row.validUntil,
          tr(quotationStatusLabels[quotationStatus(row, today)]),
          csvAmount(row.totals.total),
        ],
      }}
      empty={
        quotations.length === 0 ? (
          <EmptyState
            icon={FilePlus2}
            title={tr(t.emptyTitle)}
            description={tr(t.emptyBody)}
            action={
              <LinkButton to={path('sales/quotations/new')} variant="primary">
                {tr(m.newQuotation)}
              </LinkButton>
            }
          />
        ) : (
          <EmptyState title={tr(t.noneInStatus)} />
        )
      }
    />
  );
}
