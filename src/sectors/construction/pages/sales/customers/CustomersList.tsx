/** Customers register: type, tier, credit limit, outstanding, available credit with a usage bar, terms, last purchase. */
import { useMemo, useState } from 'react';
import { Ban, CreditCard, TriangleAlert, UserPlus, Users, Wallet } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  Select,
  StatTile,
  type Column,
} from '@/core/ui';
import {
  customerRows,
  customerTypeLabels,
  priceTierLabels,
  vocab,
  type ConstructionData,
  type CustomerRow,
  type CustomerType,
} from '@/sectors/construction/data';
import { CustomerTypeBadge, TierBadge } from '../components/badges';
import { creditTone, csvAmount, daysText } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  title: { en: 'Customers and credit accounts', ar: 'العملاء والحسابات الآجلة' },
  subtitle: {
    en: 'Who buys from the yard, on which prices and terms, and how much credit each account has left.',
    ar: 'من يشتري من المعرض وبأي أسعار وشروط، وكم بقي لكل حساب من ائتمان.',
  },
  addCustomer: { en: 'Add customer', ar: 'إضافة عميل' },
  onFile: { en: 'Customers on file', ar: 'العملاء المسجَّلون' },
  creditAccounts: { en: 'Credit accounts: {n}', ar: 'الحسابات الآجلة: {n}' },
  outstanding: { en: 'Outstanding', ar: 'المستحق' },
  outstandingOmr: { en: 'Outstanding (OMR)', ar: 'المستحق (ر.ع.)' },
  overdueOf: { en: '{amount} overdue', ar: 'منها {amount} متأخرة' },
  nearLimit: { en: 'Accounts near their limit', ar: 'حسابات قاربت حدها' },
  nearLimitHint: { en: 'At 80% of the credit limit or more', ar: 'عند 80% من الحد الائتماني أو أكثر' },
  overLimit: { en: 'Accounts over their limit', ar: 'حسابات تجاوزت حدها' },
  overLimitHint: { en: 'New orders need the manager’s approval', ar: 'الأوامر الجديدة تحتاج اعتماد المدير' },
  search: { en: 'Search by name, phone or C.R.', ar: 'ابحث بالاسم أو الهاتف أو السجل التجاري' },
  filterType: { en: 'Filter by account type', ar: 'تصفية حسب نوع الحساب' },
  allTypes: { en: 'Cash and credit', ar: 'النقدي والآجل' },
  limitOmr: { en: 'Credit limit (OMR)', ar: 'الحد الائتماني (ر.ع.)' },
  available: { en: 'Available credit', ar: 'الائتمان المتاح' },
  availableOmr: { en: 'Available credit (OMR)', ar: 'الائتمان المتاح (ر.ع.)' },
  used: { en: 'Used {pct}', ar: 'المستخدم {pct}' },
  lastPurchase: { en: 'Last purchase', ar: 'آخر شراء' },
  never: { en: 'No purchase yet', ar: 'لم يشترِ بعد' },
  builtIn: { en: 'Counter', ar: 'المعرض' },
  emptyTitle: { en: 'No customers match', ar: 'لا يوجد عملاء مطابقون' },
});

export interface CustomersListProps {
  data: ConstructionData;
  canManage: boolean;
  onOpen: (customerId: string) => void;
  onAdd: () => void;
}

export function CustomersList({ data, canManage, onOpen, onAdd }: CustomersListProps) {
  const { tr, L, date, pct, money, lang } = useI18n();
  const [type, setType] = useState<CustomerType | ''>('');
  const all = useMemo(() => customerRows(data), [data]);
  const rows = useMemo(() => (type ? all.filter((row) => row.customer.type === type) : all), [all, type]);

  const stats = useMemo(() => {
    const credit = all.filter((row) => row.customer.type === 'credit' && row.customer.active);
    return {
      total: all.filter((row) => !row.customer.walkIn).length,
      credit: credit.length,
      outstanding: all.reduce((sum, row) => sum + row.outstanding, 0),
      overdue: all.reduce((sum, row) => sum + row.overdue, 0),
      near: credit.filter((row) => row.credit.usagePct >= 80 && !row.credit.overLimit).length,
      over: credit.filter((row) => row.credit.overLimit).length,
    };
  }, [all]);

  const columns: Column<CustomerRow>[] = [
    {
      key: 'name',
      header: tr(common.name),
      cell: ({ customer }) => {
        const other = lang === 'ar' ? customer.name_en : customer.name_ar;
        return (
          <div className="min-w-44">
            <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
              {L(customer)}
              {customer.walkIn ? (
                <Badge size="sm" icon={false}>
                  {tr(t.builtIn)}
                </Badge>
              ) : null}
              {!customer.active ? (
                <Badge size="sm" tone="neutral" icon={Ban}>
                  {tr(common.inactive)}
                </Badge>
              ) : null}
            </p>
            {other && other !== L(customer) ? (
              <p className="text-[13px] text-ink-2" dir="auto">
                {other}
              </p>
            ) : null}
          </div>
        );
      },
      sortValue: ({ customer }) => L(customer),
    },
    { key: 'type', header: tr(common.type), cell: ({ customer }) => <CustomerTypeBadge type={customer.type} size="sm" />, sortValue: ({ customer }) => customer.type },
    { key: 'tier', header: tr(m.tier), cell: ({ customer }) => <TierBadge tier={customer.priceTier} size="sm" />, sortValue: ({ customer }) => customer.priceTier, hideBelow: 'lg' },
    {
      key: 'phone',
      header: tr(common.phone),
      cell: ({ customer }) => (customer.phone ? <span className="num">{customer.phone}</span> : <span className="text-ink-3">—</span>),
      hideBelow: 'xl',
    },
    {
      key: 'limit',
      header: tr(t.limitOmr),
      align: 'end',
      cell: ({ customer }) => (customer.type === 'credit' ? <Money value={customer.creditLimit} plain /> : <span className="text-ink-3">—</span>),
      sortValue: ({ customer }) => (customer.type === 'credit' ? customer.creditLimit : null),
      hideBelow: 'md',
    },
    {
      key: 'outstanding',
      header: tr(t.outstandingOmr),
      align: 'end',
      cell: (row) =>
        row.outstanding > 0 ? (
          <div>
            <Money value={row.outstanding} plain strong />
            {row.overdue > 0 ? <p className="text-xs font-medium text-bad">{tr(t.overdueOf, { amount: money(row.overdue) })}</p> : null}
          </div>
        ) : (
          <span className="text-ink-3">—</span>
        ),
      sortValue: (row) => row.outstanding,
      footer: <Money value={rows.reduce((sum, row) => sum + row.outstanding, 0)} plain />,
    },
    {
      key: 'available',
      header: tr(t.availableOmr),
      cell: ({ customer, credit }) =>
        customer.type === 'credit' ? (
          <div className="w-36">
            <div className="flex items-baseline justify-between gap-2">
              <Money value={credit.available} plain strong />
              <span className="num text-xs text-ink-2">{tr(t.used, { pct: pct(credit.usagePct, 0) })}</span>
            </div>
            <ProgressBar value={credit.usagePct} tone={creditTone(credit.usagePct)} size="sm" className="mt-1" label={tr(m.creditUsage, { pct: pct(credit.usagePct, 0) })} />
          </div>
        ) : (
          <span className="text-ink-3">—</span>
        ),
      sortValue: ({ customer, credit }) => (customer.type === 'credit' ? credit.usagePct : null),
    },
    {
      key: 'terms',
      header: tr(vocab.paymentTerms),
      cell: ({ customer }) =>
        customer.type === 'credit' ? <span className="num">{daysText(customer.paymentTermsDays, lang)}</span> : <span className="text-ink-2">{tr(common.cash)}</span>,
      sortValue: ({ customer }) => customer.paymentTermsDays,
      hideBelow: 'lg',
    },
    {
      key: 'last',
      header: tr(t.lastPurchase),
      cell: (row) =>
        row.lastPurchaseDate ? <span className="tabular whitespace-nowrap">{date(row.lastPurchaseDate)}</span> : <span className="text-ink-3">{tr(t.never)}</span>,
      sortValue: (row) => row.lastPurchaseDate ?? '',
      hideBelow: 'md',
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(t.title)}
        subtitle={tr(t.subtitle)}
        actions={
          canManage ? (
            <Button variant="primary" icon={UserPlus} onClick={onAdd} data-testid="add-customer">
              {tr(t.addCustomer)}
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={tr(t.onFile)} value={<span className="num">{stats.total}</span>} hint={tr(t.creditAccounts, { n: stats.credit })} icon={Users} />
          <StatTile
            label={tr(t.outstanding)}
            value={<Money value={stats.outstanding} />}
            hint={stats.overdue > 0 ? tr(t.overdueOf, { amount: money(stats.overdue) }) : undefined}
            icon={Wallet}
          />
          <StatTile label={tr(t.nearLimit)} value={<span className="num">{stats.near}</span>} hint={tr(t.nearLimitHint)} icon={CreditCard} tone={stats.near > 0 ? 'warn' : undefined} />
          <StatTile label={tr(t.overLimit)} value={<span className="num">{stats.over}</span>} hint={tr(t.overLimitHint)} icon={TriangleAlert} tone={stats.over > 0 ? 'bad' : undefined} />
        </div>

        <Panel padding="none">
          <DataTable
            bare
            caption={tr(t.title)}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.customer.id}
            onRowClick={(row) => onOpen(row.customer.id)}
            initialSort={{ key: 'outstanding', dir: 'desc' }}
            search={{
              placeholder: tr(t.search),
              text: ({ customer }) => `${customer.name_ar} ${customer.name_en} ${customer.phone} ${customer.cr ?? ''} ${customer.contactName ?? ''}`,
            }}
            toolbar={
              <Select
                className="w-full sm:w-48"
                aria-label={tr(t.filterType)}
                value={type}
                onChange={(value) => setType(value as CustomerType | '')}
                options={[
                  { value: '', label: tr(t.allTypes) },
                  { value: 'credit', label: tr(customerTypeLabels.credit) },
                  { value: 'cash', label: tr(customerTypeLabels.cash) },
                ]}
              />
            }
            csv={{
              filename: 'customers.csv',
              headers: [
                tr(common.nameEn),
                tr(common.nameAr),
                tr(common.type),
                tr(m.tier),
                tr(common.phone),
                tr(t.limitOmr),
                tr(t.outstandingOmr),
                tr(t.availableOmr),
                tr(vocab.paymentTerms),
                tr(t.lastPurchase),
              ],
              row: ({ customer, credit, outstanding, lastPurchaseDate }) => [
                customer.name_en,
                customer.name_ar,
                tr(customerTypeLabels[customer.type]),
                tr(priceTierLabels[customer.priceTier]),
                customer.phone,
                customer.type === 'credit' ? csvAmount(customer.creditLimit) : '',
                csvAmount(outstanding),
                customer.type === 'credit' ? csvAmount(credit.available) : '',
                customer.type === 'credit' ? customer.paymentTermsDays : '',
                lastPurchaseDate ?? '',
              ],
            }}
            empty={<EmptyState icon={Users} title={tr(t.emptyTitle)} />}
          />
        </Panel>
      </div>
    </>
  );
}
