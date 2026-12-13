/**
 * Suppliers & price lists — `suppliers`. The supplier register (terms, categories, lead time, open orders,
 * payable balance) with add / edit; `?supplier=<id>` opens that supplier's file: contacts, its price list editor
 * and its purchase orders and bills (`&tab=prices|orders|bills`).
 */
import { useMemo, useState } from 'react';
import { CircleCheck, CircleOff, Handshake, Plus, Wallet } from 'lucide-react';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Badge, Button, DataTable, EmptyState, Money, PageHeader, Panel, StatTile, Switch, type Column } from '@/core/ui';
import { skuCategoryLabels, supplierRows, useConstruction, vocab, type SupplierRow } from '@/sectors/construction/data';
import { SupplierFormDrawer } from './components/SupplierFormDrawer';
import { useDayCount, usePermissions, useUrlState } from './hooks';
import { csvAmount } from './lib';
import { m } from './messages';
import { SupplierFile } from './suppliers/SupplierFile';

const t = defineMessages({
  title: { en: 'Suppliers & price lists', ar: 'المورّدون وقوائم الأسعار' },
  subtitle: {
    en: 'Who the warehouse buys from, on what terms, and what each supplier charges. Open a supplier to edit its price list.',
    ar: 'من يشتري منهم المستودع وبأي شروط وما يتقاضاه كل مورّد. افتح ملف المورّد لتعديل قائمة أسعاره.',
  },
  addSupplier: { en: 'Add supplier', ar: 'إضافة مورّد' },
  activeSuppliers: { en: 'Active suppliers', ar: 'مورّدون نشطون' },
  inactiveCount: { en: 'Inactive: {n}', ar: 'غير نشطين: {n}' },
  totalPayable: { en: 'Owed to suppliers', ar: 'المستحق للمورّدين' },
  overdueHint: { en: '{value} overdue', ar: '{value} متأخرة' },
  nothingOverdue: { en: 'Nothing overdue', ar: 'لا متأخرات' },
  openOrders: { en: 'Open purchase orders', ar: 'أوامر شراء مفتوحة' },
  openOrdersHint: { en: 'Draft to partially received', ar: 'من المسودة إلى المستلَم جزئياً' },
  pricedSkus: { en: 'Price-list rows', ar: 'بنود قوائم الأسعار' },
  pricedHint: { en: 'Across all suppliers', ar: 'لدى جميع المورّدين' },
  register: { en: 'Supplier register', ar: 'سجل المورّدين' },
  search: { en: 'Search by name, phone or C.R.', ar: 'ابحث بالاسم أو الهاتف أو السجل التجاري' },
  showInactive: { en: 'Show inactive', ar: 'إظهار غير النشطين' },
  categories: { en: 'Supplies', ar: 'يورّد' },
  priced: { en: 'Priced SKUs', ar: 'أصناف مسعّرة' },
  orders: { en: 'Open POs', ar: 'أوامر مفتوحة' },
  payable: { en: 'Payable (OMR)', ar: 'المستحق (ر.ع.)' },
  overdue: { en: 'Overdue (OMR)', ar: 'المتأخر (ر.ع.)' },
  lastOrder: { en: 'Last order', ar: 'آخر أمر' },
  moreCategories: { en: '+{n}', ar: '+{n}' },
  emptyTitle: { en: 'No suppliers yet', ar: 'لا يوجد مورّدون بعد' },
  emptyBody: { en: 'Add the first supplier, then enter its price list.', ar: 'أضف أول مورّد ثم أدخل قائمة أسعاره.' },
  csvTerms: { en: 'Terms (days)', ar: 'شروط السداد (يوم)' },
  csvLead: { en: 'Lead time (days)', ar: 'مدة التوريد (يوم)' },
});

export default function SuppliersPage() {
  const { tr, L, date, money, lang } = useI18n();
  const data = useConstruction();
  const { canPurchase } = usePermissions();
  const dayCount = useDayCount();
  const [params, setUrl] = useUrlState();
  const openSupplier = data.suppliers.find((supplier) => supplier.id === params.get('supplier'));
  useDocumentTitle(openSupplier ? L(openSupplier) : tr(t.title));

  const [showInactive, setShowInactive] = useState(false);
  const [adding, setAdding] = useState(false);

  const today = todayISO();
  const all = useMemo(() => supplierRows(data, today), [data, today]);
  const rows = useMemo(() => (showInactive ? all : all.filter((row) => row.supplier.active)), [all, showInactive]);
  const inactive = all.filter((row) => !row.supplier.active).length;

  if (openSupplier) return <SupplierFile supplier={openSupplier} />;

  const totals = all.reduce(
    (sum, row) => ({ payable: sum.payable + row.payable, overdue: sum.overdue + row.overdue, openOrders: sum.openOrders + row.openOrders, priced: sum.priced + row.pricedSkus }),
    { payable: 0, overdue: 0, openOrders: 0, priced: 0 },
  );

  const columns: Column<SupplierRow>[] = [
    {
      key: 'name',
      header: tr(common.supplier),
      cell: (row) => (
        <div className="min-w-40">
          <p className="font-medium text-ink">{L(row.supplier)}</p>
          <p className="text-[13px] text-ink-2">
            <bdi lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? row.supplier.name_en : row.supplier.name_ar}</bdi>
          </p>
          {row.supplier.active ? null : (
            <Badge tone="neutral" icon={CircleOff} size="sm" className="mt-1">
              {tr(common.inactive)}
            </Badge>
          )}
        </div>
      ),
      sortValue: (row) => L(row.supplier),
    },
    {
      key: 'phone',
      header: tr(common.phone),
      cell: (row) => <span className="num whitespace-nowrap">{row.supplier.phone}</span>,
      hideBelow: 'lg',
    },
    {
      key: 'terms',
      header: tr(vocab.paymentTerms),
      cell: (row) => (
        <span className="whitespace-nowrap">{row.supplier.paymentTermsDays > 0 ? dayCount(row.supplier.paymentTermsDays) : tr(m.termsCash)}</span>
      ),
      sortValue: (row) => row.supplier.paymentTermsDays,
      hideBelow: 'md',
    },
    {
      key: 'categories',
      hideBelowWidth: 1024,
      header: tr(t.categories),
      cell: (row) => (
        <div className="flex max-w-48 flex-wrap gap-1">
          {row.supplier.categories.slice(0, 2).map((category) => (
            <Badge key={category} size="sm">
              {tr(skuCategoryLabels[category])}
            </Badge>
          ))}
          {row.supplier.categories.length > 2 ? (
            <Badge size="sm" title={row.supplier.categories.slice(2).map((category) => tr(skuCategoryLabels[category])).join('، ')}>
              <span className="num">{tr(t.moreCategories, { n: row.supplier.categories.length - 2 })}</span>
            </Badge>
          ) : null}
          {row.supplier.categories.length === 0 ? <span className="text-ink-3">—</span> : null}
        </div>
      ),
      hideBelow: 'xl',
    },
    {
      key: 'lead',
      header: tr(vocab.leadTime),
      cell: (row) => <span className="whitespace-nowrap">{row.supplier.leadTimeDays > 0 ? dayCount(row.supplier.leadTimeDays) : tr(m.sameDay)}</span>,
      sortValue: (row) => row.supplier.leadTimeDays,
      hideBelow: 'lg',
    },
    {
      key: 'priced',
      header: tr(t.priced),
      align: 'end',
      cell: (row) => <span className="num">{row.pricedSkus}</span>,
      sortValue: (row) => row.pricedSkus,
      hideBelow: 'md',
    },
    {
      key: 'orders',
      header: tr(t.orders),
      align: 'end',
      cell: (row) => (row.openOrders > 0 ? <span className="num font-medium">{row.openOrders}</span> : <span className="text-ink-3">—</span>),
      sortValue: (row) => row.openOrders,
      footer: (visible) => <span className="num">{visible.reduce((sum, row) => sum + row.openOrders, 0)}</span>,
    },
    {
      key: 'payable',
      header: tr(t.payable),
      align: 'end',
      cell: (row) => (
        <div>
          {row.payable > 0 ? <Money value={row.payable} plain strong /> : <span className="text-ink-3">—</span>}
          {row.overdue > 0 ? (
            <p className="text-xs font-medium whitespace-nowrap text-bad">{tr(t.overdueHint, { value: money(row.overdue) })}</p>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.payable,
      footer: (visible) => <Money value={visible.reduce((sum, row) => sum + row.payable, 0)} plain />,
    },
    {
      key: 'last',
      hideBelowWidth: 1024,
      header: tr(t.lastOrder),
      cell: (row) => (row.lastOrderDate ? <span className="tabular whitespace-nowrap">{date(row.lastOrderDate)}</span> : <span className="text-ink-3">—</span>),
      sortValue: (row) => row.lastOrderDate,
      hideBelow: 'xl',
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(t.title)}
        subtitle={tr(t.subtitle)}
        actions={
          canPurchase ? (
            <Button variant="primary" icon={Plus} onClick={() => setAdding(true)} data-testid="supplier-add">
              {tr(t.addSupplier)}
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(t.activeSuppliers)}
            value={all.length - inactive}
            hint={inactive > 0 ? tr(t.inactiveCount, { n: inactive }) : undefined}
            icon={Handshake}
          />
          <StatTile
            label={tr(t.totalPayable)}
            value={<Money value={totals.payable} />}
            hint={totals.overdue > 0 ? tr(t.overdueHint, { value: money(totals.overdue) }) : tr(t.nothingOverdue)}
            icon={Wallet}
            tone={totals.overdue > 0 ? 'warn' : undefined}
          />
          <StatTile label={tr(t.openOrders)} value={totals.openOrders} hint={tr(t.openOrdersHint)} />
          <StatTile label={tr(t.pricedSkus)} value={totals.priced} hint={tr(t.pricedHint)} icon={CircleCheck} />
        </div>

        <Panel title={tr(t.register)} padding="none">
          <DataTable
            bare
            caption={tr(t.register)}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.supplier.id}
            onRowClick={(row) => setUrl({ supplier: row.supplier.id, tab: null }, { push: true })}
            initialSort={{ key: 'name', dir: 'asc' }}
            search={{
              placeholder: tr(t.search),
              text: (row) => `${row.supplier.name_ar} ${row.supplier.name_en} ${row.supplier.phone} ${row.supplier.cr ?? ''} ${row.supplier.contactName ?? ''} ${row.supplier.contactName_en ?? ''}`,
            }}
            toolbar={inactive > 0 ? <Switch checked={showInactive} onChange={setShowInactive} label={tr(t.showInactive)} /> : undefined}
            csv={{
              filename: 'suppliers.csv',
              headers: [
                tr(common.nameEn),
                tr(common.nameAr),
                tr(common.phone),
                tr(t.csvTerms),
                tr(t.csvLead),
                tr(t.categories),
                tr(t.priced),
                tr(t.orders),
                tr(t.payable),
                tr(t.overdue),
                tr(common.status),
              ],
              row: (row) => [
                row.supplier.name_en,
                row.supplier.name_ar,
                row.supplier.phone,
                row.supplier.paymentTermsDays,
                row.supplier.leadTimeDays,
                row.supplier.categories.map((category) => tr(skuCategoryLabels[category])).join(' / '),
                row.pricedSkus,
                row.openOrders,
                csvAmount(row.payable),
                csvAmount(row.overdue),
                tr(row.supplier.active ? common.active : common.inactive),
              ],
            }}
            empty={
              <EmptyState
                icon={Handshake}
                title={tr(t.emptyTitle)}
                description={tr(t.emptyBody)}
                action={
                  canPurchase ? (
                    <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
                      {tr(t.addSupplier)}
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        </Panel>
      </div>

      <SupplierFormDrawer open={adding} onClose={() => setAdding(false)} onSaved={(supplier) => setUrl({ supplier: supplier.id, tab: 'prices' }, { push: true })} />
    </>
  );
}
