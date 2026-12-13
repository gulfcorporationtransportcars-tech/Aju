/**
 * A customer's account: credit position, open orders, invoices, payments and the statement with its
 * running balance (printable as "Statement of Account — كشف حساب").
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Ban, ClipboardCheck, FilePlus2, HandCoins, Pencil, Printer } from 'lucide-react';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { PrintPreview } from '@/core/print';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  EmptyState,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  StatTile,
  Tabs,
  type Column,
} from '@/core/ui';
import {
  bilingualText,
  invoiceBalance,
  orderFulfilment,
  paymentMethodLabels,
  vocab,
  type CustomerAccount as Account,
  type SalesInvoice,
  type SalesOrder,
  type StatementLine,
} from '@/sectors/construction/data';
import { CustomerTypeBadge, InvoiceBadge, OrderBadge, TierBadge } from '../components/badges';
import { CreditPosition } from '../components/CreditPanel';
import { StatementDocument } from '../components/documents';
import { PaymentDialog } from '../components/PaymentDialog';
import { SalesOrderFormModal } from '../components/SalesOrderFormModal';
import { csvAmount, daysText, paymentRows, type PaymentRow } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  outstanding: { en: 'Outstanding', ar: 'المستحق' },
  overdue: { en: 'Overdue', ar: 'المتأخر' },
  notOverdue: { en: 'Nothing is past due', ar: 'لا توجد مبالغ متأخرة' },
  invoicedTotal: { en: 'Invoiced to date', ar: 'إجمالي الفواتير' },
  lastPurchase: { en: 'Last purchase {date}', ar: 'آخر شراء {date}' },
  noPurchase: { en: 'No purchase yet', ar: 'لم يشترِ بعد' },
  openOrders: { en: 'Open orders', ar: 'الأوامر المفتوحة' },
  ordersAwaiting: { en: 'Not yet invoiced: {amount}', ar: 'لم يُفوتر بعد: {amount}' },
  views: { en: 'Account views', ar: 'عروض الحساب' },
  tabOrders: { en: 'Open orders', ar: 'الأوامر المفتوحة' },
  tabInvoices: { en: 'Invoices', ar: 'الفواتير' },
  tabPayments: { en: 'Payments', ar: 'الدفعات' },
  tabStatement: { en: 'Statement', ar: 'كشف الحساب' },
  toInvoice: { en: 'To invoice (OMR)', ar: 'غير مفوتر (ر.ع.)' },
  noOpenOrders: { en: 'No open orders', ar: 'لا توجد أوامر مفتوحة' },
  noOpenOrdersBody: { en: 'Orders appear here until they are fully delivered and invoiced.', ar: 'تظهر الأوامر هنا إلى أن تُسلَّم وتُفوتر بالكامل.' },
  noInvoices: { en: 'No invoices yet', ar: 'لا توجد فواتير بعد' },
  noPayments: { en: 'No payments received yet', ar: 'لم تُستلم دفعات بعد' },
  entry: { en: 'Entry', ar: 'البيان' },
  entryInvoice: { en: 'Tax invoice', ar: 'فاتورة ضريبية' },
  entryPayment: { en: 'Payment received', ar: 'دفعة مستلمة' },
  debit: { en: 'Debit (OMR)', ar: 'مدين (ر.ع.)' },
  credit: { en: 'Credit (OMR)', ar: 'دائن (ر.ع.)' },
  runningBalance: { en: 'Balance (OMR)', ar: 'الرصيد (ر.ع.)' },
  printStatement: { en: 'Print statement', ar: 'طباعة كشف الحساب' },
  statementTitle: { en: 'Statement of account, {name}', ar: 'كشف حساب {name}' },
  statementEmpty: { en: 'Nothing on the statement yet', ar: 'لا توجد قيود في الكشف بعد' },
  details: { en: 'Customer details', ar: 'بيانات العميل' },
  since: { en: 'Customer since', ar: 'عميل منذ' },
  inactiveNote: {
    en: 'This account is inactive: it cannot be quoted, ordered for or sold to until it is reactivated.',
    ar: 'هذا الحساب غير نشط: لا يمكن إصدار عروض أو أوامر أو البيع له حتى يُعاد تفعيله.',
  },
  walkInNote: { en: 'The built-in account for counter sales to customers who are not on file.', ar: 'الحساب المدمج لمبيعات المعرض للعملاء غير المسجَّلين.' },
  invoiceRef: { en: 'Invoice', ar: 'الفاتورة' },
});

type AccountTab = 'orders' | 'invoices' | 'payments' | 'statement';
const PANEL_ID = 'customer-account-panel';

export interface CustomerAccountProps {
  account: Account;
  canSell: boolean;
  canManage: boolean;
  onEdit: () => void;
}

export function CustomerAccount({ account, canSell, canManage, onEdit }: CustomerAccountProps) {
  const { tr, L, date, money, lang } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const { customer, credit } = account;
  const [tab, setTab] = useState<AccountTab>(account.openOrders.length > 0 ? 'orders' : 'invoices');
  const [payId, setPayId] = useState<string | null>(null);
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  const outstanding = credit.receivables;
  const payments = useMemo(() => paymentRows(account.invoices), [account.invoices]);
  // Date order, oldest first, as an accountant reads a statement: the running balance builds downward.
  const statementRows = useMemo(() => account.statement.map((line, index) => ({ line, index })), [account.statement]);
  const payInvoice = payId ? account.invoices.find((invoice) => invoice.id === payId) : undefined;
  const sellable = canSell && customer.active && !customer.walkIn;

  const orderColumns: Column<SalesOrder>[] = [
    {
      key: 'number',
      header: tr(common.number),
      cell: (order) => (
        <Link to={path(`sales/orders/${order.id}`)} className="num font-medium text-accent-ink hover:underline">
          {order.number}
        </Link>
      ),
      sortValue: (order) => order.number,
    },
    { key: 'date', header: tr(common.date), cell: (order) => <span className="tabular whitespace-nowrap">{date(order.date)}</span>, sortValue: (order) => order.date },
    {
      key: 'lpo',
      header: tr(vocab.lpoNumber),
      cell: (order) => (order.lpoNumber ? <span className="num">{order.lpoNumber}</span> : <span className="text-ink-3">—</span>),
      hideBelow: 'sm',
    },
    { key: 'status', header: tr(common.status), cell: (order) => <OrderBadge status={order.status} size="sm" /> },
    {
      key: 'total',
      header: tr(m.valueOmr),
      align: 'end',
      cell: (order) => <Money value={order.totals.total} plain />,
      sortValue: (order) => order.totals.total,
      footer: <Money value={account.openOrders.reduce((sum, order) => sum + order.totals.total, 0)} plain />,
    },
    {
      key: 'toInvoice',
      header: tr(t.toInvoice),
      align: 'end',
      cell: (order) => {
        const fulfilment = orderFulfilment(order);
        return <Money value={fulfilment.toDeliverValue + fulfilment.toInvoiceValue} plain />;
      },
      footer: <Money value={credit.openOrders} plain />,
      hideBelow: 'md',
    },
  ];

  const invoiceColumns: Column<SalesInvoice>[] = [
    {
      key: 'number',
      header: tr(common.number),
      cell: (invoice) => (
        <Link to={path(`sales/invoices/${invoice.id}`)} className="num font-medium text-accent-ink hover:underline">
          {invoice.number}
        </Link>
      ),
      sortValue: (invoice) => invoice.number,
    },
    { key: 'date', header: tr(common.date), cell: (invoice) => <span className="tabular whitespace-nowrap">{date(invoice.date)}</span>, sortValue: (invoice) => invoice.date },
    {
      key: 'due',
      header: tr(common.dueDate),
      cell: (invoice) =>
        invoice.paymentType === 'credit' ? <span className="tabular whitespace-nowrap">{date(invoice.dueDate)}</span> : <span className="text-ink-2">{tr(m.cashInvoice)}</span>,
      sortValue: (invoice) => invoice.dueDate,
      hideBelow: 'md',
    },
    { key: 'status', header: tr(common.status), cell: (invoice) => <InvoiceBadge invoice={invoice} size="sm" /> },
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      cell: (invoice) => <Money value={invoice.totals.total} plain />,
      sortValue: (invoice) => invoice.totals.total,
      footer: (visible) => <Money value={visible.reduce((sum, invoice) => sum + (invoice.status === 'void' ? 0 : invoice.totals.total), 0)} plain />,
    },
    {
      key: 'balance',
      header: tr(m.balanceOmr),
      align: 'end',
      cell: (invoice) => {
        const balance = invoiceBalance(invoice);
        return balance > 0 ? <Money value={balance} plain strong /> : <span className="text-ink-3">—</span>;
      },
      sortValue: (invoice) => invoiceBalance(invoice),
      footer: (visible) => <Money value={visible.reduce((sum, invoice) => sum + (invoice.status === 'void' ? 0 : invoiceBalance(invoice)), 0)} plain />,
    },
    ...(canSell
      ? [
          {
            key: 'action',
            header: tr(m.nextAction),
            cell: (invoice: SalesInvoice) =>
              invoiceBalance(invoice) > 0 ? (
                <Button size="sm" variant="outline" icon={HandCoins} onClick={() => setPayId(invoice.id)}>
                  {tr(m.recordPayment)}
                </Button>
              ) : (
                <span className="text-ink-3">—</span>
              ),
          } satisfies Column<SalesInvoice>,
        ]
      : []),
  ];

  const paymentColumns: Column<PaymentRow>[] = [
    { key: 'date', header: tr(common.date), cell: ({ payment }) => <span className="tabular whitespace-nowrap">{date(payment.date)}</span>, sortValue: ({ payment }) => payment.date },
    {
      key: 'invoice',
      header: tr(t.invoiceRef),
      cell: ({ invoice }) => (
        <Link to={path(`sales/invoices/${invoice.id}`)} className="num font-medium text-accent-ink hover:underline">
          {invoice.number}
        </Link>
      ),
      sortValue: ({ invoice }) => invoice.number,
    },
    { key: 'method', header: tr(common.paymentMethod), cell: ({ payment }) => tr(paymentMethodLabels[payment.method]), sortValue: ({ payment }) => payment.method },
    {
      key: 'reference',
      header: tr(common.reference),
      cell: ({ payment }) => (payment.reference ? <span className="num">{payment.reference}</span> : <span className="text-ink-3">—</span>),
      hideBelow: 'sm',
    },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: ({ payment }) => <Money value={payment.amount} plain strong />,
      sortValue: ({ payment }) => payment.amount,
      footer: <Money value={payments.reduce((sum, row) => sum + row.payment.amount, 0)} plain />,
    },
  ];

  const statementColumns: Column<{ line: StatementLine; index: number }>[] = [
    { key: 'date', header: tr(common.date), cell: ({ line }) => <span className="tabular whitespace-nowrap">{date(line.date)}</span> },
    {
      key: 'ref',
      header: tr(common.reference),
      cell: ({ line }) => (
        <Link to={path(`sales/invoices/${line.invoiceId}`)} className="num text-accent-ink hover:underline">
          {line.ref}
        </Link>
      ),
    },
    { key: 'entry', header: tr(t.entry), cell: ({ line }) => tr(line.kind === 'invoice' ? t.entryInvoice : t.entryPayment), hideBelow: 'sm' },
    {
      key: 'debit',
      header: tr(t.debit),
      align: 'end',
      cell: ({ line }) => (line.debit ? <Money value={line.debit} plain /> : <span className="text-ink-3">—</span>),
      footer: <Money value={account.statement.reduce((sum, line) => sum + line.debit, 0)} plain />,
    },
    {
      key: 'credit',
      header: tr(t.credit),
      align: 'end',
      cell: ({ line }) => (line.credit ? <Money value={line.credit} plain /> : <span className="text-ink-3">—</span>),
      footer: <Money value={account.statement.reduce((sum, line) => sum + line.credit, 0)} plain />,
    },
    {
      key: 'balance',
      header: tr(t.runningBalance),
      align: 'end',
      cell: ({ line }) => <Money value={line.balance} plain strong />,
      footer: <Money value={account.statement.length > 0 ? account.statement[account.statement.length - 1]!.balance : 0} plain />,
    },
  ];

  const otherName = lang === 'ar' ? customer.name_en : customer.name_ar;

  return (
    <>
      <PageHeader
        title={L(customer)}
        subtitle={otherName && otherName !== L(customer) ? <span dir="auto">{otherName}</span> : undefined}
        back={{ to: path('customers'), label: tr(m.backToCustomers) }}
        meta={
          <>
            <CustomerTypeBadge type={customer.type} />
            <TierBadge tier={customer.priceTier} />
            {!customer.active ? (
              <Badge tone="neutral" icon={Ban}>
                {tr(common.inactive)}
              </Badge>
            ) : null}
            {customer.phone ? <span className="num">{customer.phone}</span> : null}
          </>
        }
        actions={
          <>
            <Button icon={Printer} onClick={() => setPrintOpen(true)} data-testid="print-statement">
              {tr(t.printStatement)}
            </Button>
            {canManage && !customer.walkIn ? (
              <Button icon={Pencil} onClick={onEdit} data-testid="edit-customer">
                {tr(common.edit)}
              </Button>
            ) : null}
            {sellable ? (
              <Button icon={ClipboardCheck} onClick={() => setOrderFormOpen(true)}>
                {tr(m.newSalesOrder)}
              </Button>
            ) : null}
            {sellable ? (
              <LinkButton to={path(`sales/quotations/new?customer=${customer.id}`)} variant="primary" icon={FilePlus2}>
                {tr(m.newQuotation)}
              </LinkButton>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {customer.walkIn ? <Alert tone="info">{tr(t.walkInNote)}</Alert> : null}
        {!customer.active ? <Alert tone="warn">{tr(t.inactiveNote)}</Alert> : null}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={tr(t.outstanding)} value={<Money value={outstanding} />} />
          <StatTile
            label={tr(t.overdue)}
            value={<Money value={account.overdue} tone="none" />}
            hint={account.overdue > 0 ? undefined : tr(t.notOverdue)}
            tone={account.overdue > 0 ? 'bad' : 'good'}
          />
          <StatTile
            label={tr(t.openOrders)}
            value={<span className="num">{account.openOrders.length}</span>}
            hint={tr(t.ordersAwaiting, { amount: money(credit.openOrders) })}
          />
          <StatTile
            label={tr(t.invoicedTotal)}
            value={<Money value={account.invoicedTotal} />}
            hint={account.lastPurchaseDate ? tr(t.lastPurchase, { date: date(account.lastPurchaseDate) }) : tr(t.noPurchase)}
          />
        </div>

        <div className="grid items-start gap-4 xl:grid-cols-3">
          <Panel padding="none" className="xl:col-span-2">
            <div className="border-b border-line px-2 pt-1">
              <Tabs
                label={tr(t.views)}
                value={tab}
                onChange={setTab}
                panelId={PANEL_ID}
                tabs={[
                  { id: 'orders', label: tr(t.tabOrders), badge: account.openOrders.length || undefined, testId: 'account-tab-orders' },
                  { id: 'invoices', label: tr(t.tabInvoices), badge: account.invoices.length || undefined, testId: 'account-tab-invoices' },
                  { id: 'payments', label: tr(t.tabPayments), badge: payments.length || undefined, testId: 'account-tab-payments' },
                  { id: 'statement', label: tr(t.tabStatement), testId: 'account-tab-statement' },
                ]}
              />
            </div>
            <div id={PANEL_ID} role="tabpanel">
              {tab === 'orders' ? (
                <DataTable
                  bare
                  caption={tr(t.tabOrders)}
                  columns={orderColumns}
                  rows={account.openOrders}
                  rowKey={(order) => order.id}
                  onRowClick={(order) => navigate(path(`sales/orders/${order.id}`))}
                  initialSort={{ key: 'number', dir: 'desc' }}
                  empty={<EmptyState title={tr(t.noOpenOrders)} description={tr(t.noOpenOrdersBody)} />}
                />
              ) : null}
              {tab === 'invoices' ? (
                <DataTable
                  bare
                  caption={tr(t.tabInvoices)}
                  columns={invoiceColumns}
                  rows={account.invoices}
                  rowKey={(invoice) => invoice.id}
                  onRowClick={(invoice) => navigate(path(`sales/invoices/${invoice.id}`))}
                  initialSort={{ key: 'number', dir: 'desc' }}
                  search={{ text: (invoice) => invoice.number }}
                  empty={<EmptyState title={tr(t.noInvoices)} />}
                />
              ) : null}
              {tab === 'payments' ? (
                <DataTable
                  bare
                  caption={tr(t.tabPayments)}
                  columns={paymentColumns}
                  rows={payments}
                  rowKey={({ payment }) => payment.id}
                  empty={<EmptyState icon={HandCoins} title={tr(t.noPayments)} />}
                />
              ) : null}
              {tab === 'statement' ? (
                <DataTable
                  bare
                  caption={tr(t.tabStatement)}
                  columns={statementColumns}
                  rows={statementRows}
                  rowKey={({ index }) => String(index)}
                  pageSize={20}
                  csv={{
                    filename: `statement-${customer.id}.csv`,
                    headers: [tr(common.date), tr(common.reference), tr(t.entry), tr(t.debit), tr(t.credit), tr(t.runningBalance)],
                    row: ({ line }) => [
                      line.date,
                      line.ref,
                      tr(line.kind === 'invoice' ? t.entryInvoice : t.entryPayment),
                      csvAmount(line.debit),
                      csvAmount(line.credit),
                      csvAmount(line.balance),
                    ],
                  }}
                  empty={<EmptyState title={tr(t.statementEmpty)} />}
                />
              ) : null}
            </div>
          </Panel>

          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
            {customer.type === 'credit' ? (
              <Panel title={tr(m.creditPosition)}>
                <CreditPosition credit={credit} />
              </Panel>
            ) : null}
            <Panel title={tr(t.details)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(common.phone), value: customer.phone ? <span className="num">{customer.phone}</span> : <span className="text-ink-3">—</span> },
                  ...(customer.contactName ? [{ label: tr(m.contact), value: <span dir="auto">{bilingualText(customer, 'contactName', lang)}</span> }] : []),
                  ...(L(customer, 'address') ? [{ label: tr(common.address), value: <span dir="auto">{L(customer, 'address')}</span> }] : []),
                  ...(customer.cr ? [{ label: tr(m.crNumber), value: <span className="num">{customer.cr}</span> }] : []),
                  ...(customer.vatin ? [{ label: tr(m.vatinNumber), value: <span className="num">{customer.vatin}</span> }] : []),
                  {
                    label: tr(vocab.paymentTerms),
                    value: customer.type === 'credit' ? daysText(customer.paymentTermsDays, lang) : tr(m.cashTerms),
                  },
                  ...(customer.walkIn ? [] : [{ label: tr(t.since), value: <span className="tabular">{date(customer.createdAt)}</span> }]),
                ]}
              />
            </Panel>
          </div>
        </div>
      </div>

      {payInvoice ? <PaymentDialog open onClose={() => setPayId(null)} invoice={payInvoice} customer={customer} /> : null}
      {sellable ? (
        <SalesOrderFormModal
          open={orderFormOpen}
          onClose={() => setOrderFormOpen(false)}
          customerId={customer.id}
          onCreated={(order) => navigate(path(`sales/orders/${order.id}`))}
        />
      ) : null}
      <PrintPreview
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        title={tr(t.statementTitle, { name: L(customer) })}
        fileName={`statement-${customer.name_en.replace(/\s+/g, '-')}`}
      >
        <StatementDocument customer={customer} statement={account.statement} asOf={todayISO()} creditLimit={credit.limit} />
      </PrintPreview>
    </>
  );
}
