/**
 * A supplier's file: contacts and terms, the price-list editor (add / update / remove rows, each marked against
 * the best price on other lists), and the supplier's purchase orders and bills. Shown by the suppliers page for
 * `?supplier=<id>`; `&tab=prices|orders|bills` selects the tab.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CircleCheck, CircleOff, HandCoins, ListPlus, Pencil, Plus, Printer, ReceiptText, ShoppingCart, Tags, Trash2 } from 'lucide-react';
import { daysBetween, todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { PrintPreview } from '@/core/print';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  IconButton,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  StatTile,
  Tabs,
  useToast,
  type Column,
  type TabItem,
} from '@/core/ui';
import {
  errorMessage,
  purchaseOrderReceipt,
  removeSupplierPrice,
  skuCategoryLabels,
  supplierPriceComparison,
  unitLabels,
  updateSupplier,
  useConstruction,
  vocab,
  type PurchaseOrder,
  type Sku,
  type Supplier,
  type SupplierBill,
  type SupplierOffer,
  type SupplierPrice,
} from '@/sectors/construction/data';
import { BillStatusBadge, LateBadge, PoStatusBadge, Qty } from '../components/bits';
import { SupplierStatementDocument } from '../components/documents';
import { PriceRowModal } from '../components/PriceRowModal';
import { SupplierFormDrawer } from '../components/SupplierFormDrawer';
import { SupplierPaymentDialog } from '../components/SupplierPaymentDialog';
import { useDayCount, usePermissions, useUrlState } from '../hooks';
import { atLeast, billBalance, csvAmount, isReceivable, poPrefillQuery } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  back: { en: 'Suppliers', ar: 'المورّدون' },
  edit: { en: 'Edit supplier', ar: 'تعديل البيانات' },
  deactivate: { en: 'Deactivate', ar: 'إيقاف التعامل' },
  reactivate: { en: 'Reactivate', ar: 'إعادة التفعيل' },
  deactivateTitle: { en: 'Deactivate {name}?', ar: 'إيقاف التعامل مع {name}؟' },
  deactivateBody: {
    en: 'New purchase orders cannot be raised to an inactive supplier and its prices leave the comparisons. Open orders and bills stay as they are.',
    ar: 'لا تُنشأ أوامر شراء جديدة لمورّد موقوف، وتخرج أسعاره من المقارنات. الأوامر والفواتير المفتوحة تبقى كما هي.',
  },
  deactivated: { en: '{name} deactivated', ar: 'تم إيقاف التعامل مع {name}' },
  reactivated: { en: '{name} reactivated', ar: 'تمت إعادة تفعيل {name}' },
  inactiveNote: {
    en: 'This supplier is inactive: no new purchase orders, and its prices are left out of comparisons.',
    ar: 'هذا المورّد موقوف: لا أوامر شراء جديدة، وأسعاره مستبعدة من المقارنات.',
  },
  vatRegistered: { en: 'VAT-registered', ar: 'مسجّل ضريبياً' },
  notVatRegistered: { en: 'Not VAT-registered', ar: 'غير مسجّل ضريبياً' },
  payable: { en: 'Payable balance', ar: 'الرصيد المستحق' },
  overdueHint: { en: '{value} overdue', ar: '{value} متأخرة' },
  nothingOverdue: { en: 'Nothing overdue', ar: 'لا متأخرات' },
  openOrders: { en: 'Open purchase orders', ar: 'أوامر شراء مفتوحة' },
  ordersTotal: { en: 'Orders in all: {n}', ar: 'إجمالي الأوامر: {n}' },
  pricedSkus: { en: 'SKUs on the price list', ar: 'أصناف في قائمة الأسعار' },
  bestCount: { en: 'Best price on {n}', ar: 'أفضل سعر في {n}' },
  termsTile: { en: 'Payment terms', ar: 'شروط السداد' },
  leadHint: { en: 'Usual delivery: {lead}', ar: 'التوريد المعتاد: {lead}' },
  contact: { en: 'Contact details', ar: 'بيانات التواصل' },
  contactPerson: { en: 'Contact person', ar: 'مسؤول التواصل' },
  cr: { en: 'C.R. no.', ar: 'رقم السجل التجاري' },
  vatin: { en: 'VATIN', ar: 'رقم التعريف الضريبي' },
  supplies: { en: 'Supplies', ar: 'يورّد' },
  tabsLabel: { en: 'Sections of the supplier file', ar: 'أقسام ملف المورّد' },
  tabPrices: { en: 'Price list', ar: 'قائمة الأسعار' },
  tabOrders: { en: 'Purchase orders', ar: 'أوامر الشراء' },
  tabBills: { en: 'Bills', ar: 'الفواتير' },
  addPrice: { en: 'Add item', ar: 'إضافة صنف' },
  searchPrices: { en: 'Search the price list', ar: 'ابحث في قائمة الأسعار' },
  costPerBase: { en: 'Cost per base unit (OMR)', ar: 'التكلفة للوحدة الأساسية (ر.ع.)' },
  updated: { en: 'Updated', ar: 'آخر تحديث' },
  position: { en: 'Against other suppliers', ar: 'مقارنةً بالمورّدين الآخرين' },
  best: { en: 'Best price', ar: 'أفضل سعر' },
  onlyOffer: { en: 'Only supplier', ar: 'المورّد الوحيد' },
  above: { en: '{pct}% above best', ar: 'أعلى من الأفضل بـ {pct}%' },
  editPrice: { en: 'Update price of {code}', ar: 'تحديث سعر {code}' },
  removePrice: { en: 'Remove {code} from the price list', ar: 'حذف {code} من قائمة الأسعار' },
  removeTitle: { en: 'Remove {code} from this price list?', ar: 'حذف {code} من قائمة الأسعار هذه؟' },
  removeBody: {
    en: 'The supplier no longer appears in the price comparison of this SKU. Past purchase orders are not changed.',
    ar: 'لن يظهر المورّد في مقارنة أسعار هذا الصنف. أوامر الشراء السابقة لا تتغير.',
  },
  removed: { en: '{code} removed from the price list', ar: 'تم حذف {code} من قائمة الأسعار' },
  pricesEmptyTitle: { en: 'The price list is empty', ar: 'قائمة الأسعار فارغة' },
  pricesEmptyBody: {
    en: 'Enter what this supplier charges so its offers appear in price comparisons and purchase orders pick up its costs.',
    ar: 'أدخل أسعار هذا المورّد لتظهر عروضه في مقارنات الأسعار وتُسحب تكاليفه إلى أوامر الشراء.',
  },
  ordersEmpty: { en: 'No purchase orders to this supplier yet', ar: 'لا توجد أوامر شراء لهذا المورّد بعد' },
  billsEmpty: { en: 'No bills from this supplier yet', ar: 'لا توجد فواتير من هذا المورّد بعد' },
  expected: { en: 'Expected', ar: 'التوريد المتوقع' },
  printStatement: { en: 'Print statement', ar: 'طباعة كشف الحساب' },
  statementTitle: { en: 'Statement of {name}', ar: 'كشف حساب {name}' },
  orderThis: { en: 'Order {code} from this supplier', ar: 'طلب {code} من هذا المورّد' },
});

type FileTab = 'prices' | 'orders' | 'bills';
const FILE_TABS: readonly FileTab[] = ['prices', 'orders', 'bills'];

interface PriceRow {
  price: SupplierPrice;
  sku: Sku;
  /** This supplier's offer among all active suppliers' (absent for an inactive supplier). */
  offer?: SupplierOffer;
  /** Number of active suppliers that list the SKU. */
  offers: number;
}

export function SupplierFile({ supplier }: { supplier: Supplier }) {
  const { tr, L, date, money, num, lang } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const data = useConstruction();
  const { canPurchase, canPay } = usePermissions();
  const dayCount = useDayCount();
  const [params, setUrl] = useUrlState();

  const tabParam = params.get('tab') as FileTab | null;
  const tab: FileTab = tabParam && FILE_TABS.includes(tabParam) ? tabParam : 'prices';

  const [editing, setEditing] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState(false);
  const [priceForm, setPriceForm] = useState<{ skuId: string | null } | null>(null);
  const [removeSkuId, setRemoveSkuId] = useState<string | null>(null);
  const [payBillId, setPayBillId] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);

  const today = todayISO();

  const priceRows = useMemo(() => {
    const rows: PriceRow[] = [];
    for (const price of data.supplierPrices) {
      if (price.supplierId !== supplier.id) continue;
      const comparison = supplierPriceComparison(data, price.skuId);
      if (!comparison) continue;
      const offer = comparison.offers.find((candidate) => candidate.supplier.id === supplier.id);
      rows.push({ price, sku: comparison.sku, ...(offer ? { offer } : {}), offers: comparison.offers.length });
    }
    return rows;
  }, [data, supplier.id]);

  const orders = useMemo(() => data.purchaseOrders.filter((order) => order.supplierId === supplier.id), [data.purchaseOrders, supplier.id]);
  const bills = useMemo(() => data.supplierBills.filter((bill) => bill.supplierId === supplier.id), [data.supplierBills, supplier.id]);
  const openBills = useMemo(() => bills.filter((bill) => billBalance(bill) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [bills]);
  const payable = openBills.reduce((sum, bill) => sum + billBalance(bill), 0);
  const overdue = openBills.reduce((sum, bill) => sum + (bill.dueDate < today ? billBalance(bill) : 0), 0);
  const openOrders = orders.filter((order) => order.status !== 'cancelled' && order.status !== 'received').length;
  const bestCount = priceRows.filter((row) => row.offer?.isBestPrice).length;
  const grnNumbers = useMemo(() => new Map(data.grns.map((grn) => [grn.id, grn.number])), [data.grns]);

  const removeRow = removeSkuId ? priceRows.find((row) => row.sku.id === removeSkuId) : undefined;
  const payBill = payBillId ? bills.find((bill) => bill.id === payBillId) : undefined;

  const toggleActive = () => {
    const result = updateSupplier(supplier.id, { active: !supplier.active });
    if (result.ok) toast.success(tr(supplier.active ? t.deactivated : t.reactivated, { name: L(supplier) }));
    else toast.error(tr(errorMessage(result.error)));
    setConfirmToggle(false);
  };

  const tabs: TabItem<FileTab>[] = [
    { id: 'prices', label: tr(t.tabPrices), icon: Tags, badge: <span className="num">{priceRows.length}</span>, testId: 'supplier-tab-prices' },
    { id: 'orders', label: tr(t.tabOrders), icon: ShoppingCart, badge: <span className="num">{orders.length}</span>, testId: 'supplier-tab-orders' },
    { id: 'bills', label: tr(t.tabBills), icon: ReceiptText, badge: <span className="num">{bills.length}</span>, testId: 'supplier-tab-bills' },
  ];

  const priceColumns: Column<PriceRow>[] = [
    {
      key: 'item',
      header: tr(m.item),
      cell: (row) => (
        <div className="min-w-44">
          <p className="font-medium text-ink">{L(row.sku)}</p>
          <Link to={path(`catalog/${row.sku.id}`)} className="num text-[13px] text-accent-ink hover:underline" title={tr(m.openSku)}>
            {row.sku.code}
          </Link>
        </div>
      ),
      sortValue: (row) => L(row.sku),
    },
    {
      key: 'cost',
      header: tr(t.costPerBase),
      align: 'end',
      cell: (row) => (
        <span className="whitespace-nowrap">
          <Money value={row.price.unitCost} plain strong />
          <span className="ms-1 text-[13px] text-ink-2">{tr(m.perUnit, { unit: tr(unitLabels[row.sku.baseUnit]) })}</span>
        </span>
      ),
      sortValue: (row) => row.price.unitCost,
    },
    {
      key: 'moq',
      header: tr(vocab.minOrderQty),
      align: 'end',
      cell: (row) => <Qty value={row.price.minOrderQty} unit={row.sku.baseUnit} />,
      sortValue: (row) => row.price.minOrderQty,
      hideBelow: 'md',
    },
    {
      key: 'lead',
      header: tr(vocab.leadTime),
      cell: (row) => <span className="whitespace-nowrap">{row.price.leadTimeDays > 0 ? dayCount(row.price.leadTimeDays) : tr(m.sameDay)}</span>,
      sortValue: (row) => row.price.leadTimeDays,
      hideBelow: 'md',
    },
    {
      key: 'updated',
      header: tr(t.updated),
      cell: (row) => <span className="tabular whitespace-nowrap">{date(row.price.updatedAt)}</span>,
      sortValue: (row) => row.price.updatedAt,
      hideBelow: 'lg',
    },
    {
      key: 'position',
      header: tr(t.position),
      cell: (row) => {
        if (!row.offer) return <span className="text-ink-3">—</span>;
        if (row.offers === 1) return <Badge size="sm">{tr(t.onlyOffer)}</Badge>;
        if (row.offer.isBestPrice) {
          return (
            <Badge tone="good" size="sm">
              {tr(t.best)}
            </Badge>
          );
        }
        return (
          <Link to={path(`price-comparison?sku=${row.sku.id}`)} className="text-[13px] text-ink-2 hover:text-accent-ink hover:underline">
            {tr(t.above, { pct: num(row.offer.abovePct, 1) })}
          </Link>
        );
      },
      sortValue: (row) => row.offer?.abovePct ?? -1,
    },
    ...(canPurchase
      ? [
          {
            key: 'actions',
            header: tr(common.actions),
            cell: (row: PriceRow) => (
              <div className="flex items-center gap-1">
                <IconButton icon={Pencil} label={tr(t.editPrice, { code: row.sku.code })} onClick={() => setPriceForm({ skuId: row.sku.id })} />
                {supplier.active && row.sku.active ? (
                  <IconButton
                    icon={ShoppingCart}
                    label={tr(t.orderThis, { code: row.sku.code })}
                    onClick={() =>
                      navigate(
                        path(`purchase-orders?${poPrefillQuery({ supplierId: supplier.id, items: [{ skuId: row.sku.id, qty: atLeast(row.sku.reorderQty, row.price.minOrderQty) }] })}`),
                      )
                    }
                  />
                ) : null}
                <IconButton icon={Trash2} label={tr(t.removePrice, { code: row.sku.code })} onClick={() => setRemoveSkuId(row.sku.id)} />
              </div>
            ),
          } satisfies Column<PriceRow>,
        ]
      : []),
  ];

  const orderColumns: Column<PurchaseOrder>[] = [
    {
      key: 'number',
      header: tr(m.poNumber),
      cell: (order) => (
        <Link to={path(`purchase-orders/${order.id}`)} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
          {order.number}
        </Link>
      ),
      sortValue: (order) => order.number,
    },
    { key: 'date', header: tr(m.orderDate), cell: (order) => <span className="tabular whitespace-nowrap">{date(order.date)}</span>, sortValue: (order) => order.date },
    {
      key: 'expected',
      header: tr(t.expected),
      cell: (order) => (
        <div className="flex flex-col items-start gap-1">
          <span className="tabular whitespace-nowrap">{date(order.expectedDate)}</span>
          {isReceivable(order) ? <LateBadge days={daysBetween(order.expectedDate, today)} /> : null}
        </div>
      ),
      sortValue: (order) => order.expectedDate,
      hideBelow: 'md',
    },
    { key: 'status', header: tr(common.status), cell: (order) => <PoStatusBadge order={order} size="sm" /> },
    {
      key: 'value',
      header: tr(m.valueNetOmr),
      align: 'end',
      cell: (order) => <Money value={order.subtotal} plain />,
      sortValue: (order) => order.subtotal,
      footer: <Money value={orders.reduce((sum, order) => sum + (order.status === 'cancelled' ? 0 : order.subtotal), 0)} plain />,
    },
    {
      key: 'received',
      header: tr(m.receivedPct),
      cell: (order) =>
        order.status === 'draft' || order.status === 'pending_approval' || order.status === 'cancelled' ? (
          <span className="text-ink-3">—</span>
        ) : (
          <div className="flex min-w-24 items-center gap-2">
            <ProgressBar value={purchaseOrderReceipt(order).receivedPct} size="sm" className="flex-1" />
            <span className="num text-[13px]">{`${num(purchaseOrderReceipt(order).receivedPct)}%`}</span>
          </div>
        ),
      hideBelow: 'lg',
    },
  ];

  const billColumns: Column<SupplierBill>[] = [
    {
      key: 'number',
      header: tr(m.billNumber),
      cell: (bill) =>
        canPay ? (
          <Link to={path(`payables?bill=${bill.id}`)} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
            {bill.number}
          </Link>
        ) : (
          <span className="num font-medium whitespace-nowrap">{bill.number}</span>
        ),
      sortValue: (bill) => bill.number,
    },
    { key: 'invoice', header: tr(vocab.supplierInvoiceNo), cell: (bill) => <span className="num">{bill.supplierInvoiceNo}</span>, hideBelow: 'md' },
    { key: 'grn', header: tr(m.grnNumber), cell: (bill) => <span className="num whitespace-nowrap">{grnNumbers.get(bill.grnId) ?? '—'}</span>, hideBelow: 'lg' },
    {
      key: 'due',
      header: tr(common.dueDate),
      cell: (bill) => (
        <div className="flex flex-col items-start gap-1">
          <span className="tabular whitespace-nowrap">{date(bill.dueDate)}</span>
          {billBalance(bill) > 0 ? <LateBadge days={daysBetween(bill.dueDate, today)} /> : null}
        </div>
      ),
      sortValue: (bill) => bill.dueDate,
    },
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      cell: (bill) => <Money value={bill.total} plain />,
      sortValue: (bill) => bill.total,
      footer: <Money value={bills.reduce((sum, bill) => sum + bill.total, 0)} plain />,
      hideBelow: 'md',
    },
    {
      key: 'balance',
      header: tr(m.balanceOmr),
      align: 'end',
      cell: (bill) => (billBalance(bill) > 0 ? <Money value={billBalance(bill)} plain strong /> : <span className="text-ink-3">—</span>),
      sortValue: (bill) => billBalance(bill),
      footer: <Money value={payable} plain />,
    },
    { key: 'status', header: tr(common.status), cell: (bill) => <BillStatusBadge bill={bill} size="sm" /> },
    ...(canPay
      ? [
          {
            key: 'pay',
            header: tr(m.nextAction),
            cell: (bill: SupplierBill) =>
              billBalance(bill) > 0 ? (
                <Button size="sm" variant="outline" icon={HandCoins} onClick={() => setPayBillId(bill.id)}>
                  {tr(m.pay)}
                </Button>
              ) : null,
          } satisfies Column<SupplierBill>,
        ]
      : []),
  ];

  const terms = supplier.paymentTermsDays > 0 ? tr(m.terms, { days: dayCount(supplier.paymentTermsDays) }) : tr(m.termsCash);
  const lead = supplier.leadTimeDays > 0 ? dayCount(supplier.leadTimeDays) : tr(m.sameDay);

  return (
    <>
      <PageHeader
        title={L(supplier)}
        subtitle={<span lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? supplier.name_en : supplier.name_ar}</span>}
        back={{ to: path('suppliers'), label: tr(t.back) }}
        meta={
          <>
            {supplier.active ? (
              <Badge tone="good">{tr(common.active)}</Badge>
            ) : (
              <Badge tone="neutral" icon={CircleOff}>
                {tr(common.inactive)}
              </Badge>
            )}
            <Badge tone={supplier.vatRegistered ? 'info' : 'neutral'} icon={false}>
              {tr(supplier.vatRegistered ? t.vatRegistered : t.notVatRegistered)}
            </Badge>
          </>
        }
        actions={
          <>
            {openBills.length > 0 && canPay ? (
              <Button icon={Printer} onClick={() => setPrinting(true)} data-testid="supplier-statement">
                {tr(t.printStatement)}
              </Button>
            ) : null}
            {canPurchase ? (
              <>
                <Button icon={supplier.active ? CircleOff : CircleCheck} onClick={() => setConfirmToggle(true)} data-testid="supplier-toggle">
                  {tr(supplier.active ? t.deactivate : t.reactivate)}
                </Button>
                <Button icon={Pencil} onClick={() => setEditing(true)} data-testid="supplier-edit">
                  {tr(t.edit)}
                </Button>
                {supplier.active ? (
                  <LinkButton variant="primary" icon={Plus} to={path(`purchase-orders?${poPrefillQuery({ supplierId: supplier.id, items: [] })}`)}>
                    {tr(m.newPo)}
                  </LinkButton>
                ) : null}
              </>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {supplier.active ? null : (
          <p className="rounded-lg border border-line bg-sunken px-4 py-3 text-sm text-ink-2">{tr(t.inactiveNote)}</p>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(t.payable)}
            value={<Money value={payable} />}
            hint={overdue > 0 ? tr(t.overdueHint, { value: money(overdue) }) : tr(t.nothingOverdue)}
            tone={overdue > 0 ? 'bad' : undefined}
            {...(canPay ? { to: path(`payables?supplier=${supplier.id}`) } : {})}
          />
          <StatTile label={tr(t.openOrders)} value={openOrders} hint={tr(t.ordersTotal, { n: orders.length })} icon={ShoppingCart} />
          <StatTile label={tr(t.pricedSkus)} value={priceRows.length} hint={supplier.active ? tr(t.bestCount, { n: bestCount }) : undefined} icon={Tags} />
          <StatTile label={tr(t.termsTile)} value={<span className="text-base sm:text-lg">{terms}</span>} hint={tr(t.leadHint, { lead })} />
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <Panel padding="none" className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 pt-2">
              <Tabs tabs={tabs} value={tab} onChange={(id) => setUrl({ tab: id === 'prices' ? null : id })} label={tr(t.tabsLabel)} />
              {tab === 'prices' && canPurchase ? (
                <Button size="sm" variant="outline" icon={ListPlus} onClick={() => setPriceForm({ skuId: null })} className="mb-2" data-testid="price-add">
                  {tr(t.addPrice)}
                </Button>
              ) : null}
            </div>

            {tab === 'prices' ? (
              <DataTable
                bare
                caption={tr(t.tabPrices)}
                columns={priceColumns}
                rows={priceRows}
                rowKey={(row) => row.price.id}
                initialSort={{ key: 'item', dir: 'asc' }}
                search={{ placeholder: tr(t.searchPrices), text: (row) => `${row.sku.code} ${row.sku.name_ar} ${row.sku.name_en}` }}
                csv={{
                  filename: `price-list-${supplier.name_en.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.csv`,
                  headers: [tr(vocab.skuCode), tr(common.nameEn), tr(common.nameAr), tr(vocab.baseUnit), tr(t.costPerBase), tr(vocab.minOrderQty), tr(vocab.leadTime), tr(t.updated)],
                  row: (row) => [
                    row.sku.code,
                    row.sku.name_en,
                    row.sku.name_ar,
                    tr(unitLabels[row.sku.baseUnit]),
                    csvAmount(row.price.unitCost),
                    row.price.minOrderQty,
                    row.price.leadTimeDays,
                    row.price.updatedAt,
                  ],
                }}
                empty={
                  <EmptyState
                    icon={Tags}
                    title={tr(t.pricesEmptyTitle)}
                    description={tr(t.pricesEmptyBody)}
                    action={
                      canPurchase ? (
                        <Button variant="primary" icon={ListPlus} onClick={() => setPriceForm({ skuId: null })}>
                          {tr(t.addPrice)}
                        </Button>
                      ) : undefined
                    }
                  />
                }
              />
            ) : tab === 'orders' ? (
              <DataTable
                bare
                caption={tr(t.tabOrders)}
                columns={orderColumns}
                rows={orders}
                rowKey={(order) => order.id}
                initialSort={{ key: 'number', dir: 'desc' }}
                empty={<EmptyState icon={ShoppingCart} title={tr(t.ordersEmpty)} />}
              />
            ) : (
              <DataTable
                bare
                caption={tr(t.tabBills)}
                columns={billColumns}
                rows={bills}
                rowKey={(bill) => bill.id}
                initialSort={{ key: 'due', dir: 'desc' }}
                empty={<EmptyState icon={ReceiptText} title={tr(t.billsEmpty)} />}
              />
            )}
          </Panel>

          <Panel title={tr(t.contact)}>
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(common.phone), value: <span className="num">{supplier.phone}</span> },
                ...(supplier.email ? [{ label: tr(common.email), value: <span className="num break-all">{supplier.email}</span> }] : []),
                ...(supplier.contactName ? [{ label: tr(t.contactPerson), value: <span dir="auto">{supplier.contactName}</span> }] : []),
                ...(L(supplier, 'address') ? [{ label: tr(common.address), value: L(supplier, 'address') }] : []),
                ...(supplier.cr ? [{ label: tr(t.cr), value: <span className="num">{supplier.cr}</span> }] : []),
                ...(supplier.vatin ? [{ label: tr(t.vatin), value: <span className="num">{supplier.vatin}</span> }] : []),
                { label: tr(vocab.paymentTerms), value: terms },
                { label: tr(vocab.leadTime), value: lead },
              ]}
            />
            {supplier.categories.length > 0 ? (
              <div className="mt-3 border-t border-line pt-3">
                <p className="text-[13px] text-ink-2">{tr(t.supplies)}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {supplier.categories.map((category) => (
                    <Badge key={category} size="sm">
                      {tr(skuCategoryLabels[category])}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </Panel>
        </div>
      </div>

      <SupplierFormDrawer open={editing} onClose={() => setEditing(false)} supplier={supplier} />
      <PriceRowModal open={priceForm !== null} onClose={() => setPriceForm(null)} supplier={supplier} skuId={priceForm?.skuId ?? null} />
      <ConfirmDialog
        open={confirmToggle && supplier.active}
        title={tr(t.deactivateTitle, { name: L(supplier) })}
        message={tr(t.deactivateBody)}
        confirmLabel={tr(t.deactivate)}
        tone="danger"
        onCancel={() => setConfirmToggle(false)}
        onConfirm={toggleActive}
      />
      <ConfirmDialog
        open={confirmToggle && !supplier.active}
        title={tr(t.reactivate)}
        message={L(supplier)}
        confirmLabel={tr(t.reactivate)}
        onCancel={() => setConfirmToggle(false)}
        onConfirm={toggleActive}
      />
      <ConfirmDialog
        open={Boolean(removeRow)}
        title={tr(t.removeTitle, { code: removeRow?.sku.code ?? '' })}
        message={tr(t.removeBody)}
        confirmLabel={tr(common.remove)}
        tone="danger"
        onCancel={() => setRemoveSkuId(null)}
        onConfirm={() => {
          if (!removeRow) return;
          const result = removeSupplierPrice(supplier.id, removeRow.sku.id);
          if (result.ok) toast.success(tr(t.removed, { code: removeRow.sku.code }));
          else toast.error(tr(errorMessage(result.error)));
          setRemoveSkuId(null);
        }}
      />
      {payBill ? <SupplierPaymentDialog open onClose={() => setPayBillId(null)} bill={payBill} supplier={supplier} /> : null}
      <PrintPreview open={printing} onClose={() => setPrinting(false)} title={tr(t.statementTitle, { name: L(supplier) })} fileName={`statement-${supplier.name_en}`}>
        <SupplierStatementDocument supplier={supplier} bills={openBills} asOf={today} />
      </PrintPreview>
    </>
  );
}
