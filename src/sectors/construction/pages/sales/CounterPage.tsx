/**
 * Counter sale — `counter`. Fast cash sale for walk-in customers: scan or search a SKU (Enter adds it, a
 * second scan increments), category shortcuts, a cart with unit / quantity / line discount and stock on hand
 * per line, optional customer (wholesale accounts get wholesale prices), totals with VAT, cash with change or
 * card, then one tap issues the paid tax invoice, deducts stock and opens its print preview.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CircleCheck,
  Minus,
  Plus,
  Printer,
  ReceiptText,
  ScanBarcode,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { scrollToInPage } from '@/core/lib/scroll';
import { PrintPreview } from '@/core/print';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import {
  Alert,
  Badge,
  Button,
  Combobox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  IconButton,
  Input,
  LinkButton,
  Money,
  MoneyInput,
  NumberInput,
  PageHeader,
  Panel,
  SegmentedControl,
  Select,
  cn,
  matchesSearch,
  useToast,
  useTouchUi,
  type Column,
} from '@/core/ui';
import {
  CAN,
  SKU_CATEGORIES,
  counterSale,
  errorMessage,
  findSkuByBarcode,
  paymentMethodLabels,
  previewSale,
  qtyDecimalsFor,
  roundQty,
  skuCategoryLabels,
  todaySales,
  unitLabels,
  unitsOf,
  useConstruction,
  type CreditApproval,
  type SalePreviewLine,
  type SalesInvoice,
  type Sku,
  type SkuCategory,
  type Unit,
} from '@/sectors/construction/data';
import { TierBadge } from './components/badges';
import { DiscountApprovalDialog } from './components/DiscountApprovalDialog';
import { CounterReceipt, InvoiceDocument } from './components/documents';
import { TotalsBlock } from './components/LineEditor';
import { cashSuggestions, indexById, lineForSku, listPrice, previewByKey, qtyText, repriceLines, toLineInputs, type LineDraft } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Counter sale', ar: 'بيع المعرض' },
  subtitle: {
    en: 'Scan a barcode or pick an item, take the payment and hand over the tax invoice.',
    ar: 'امسح الباركود أو اختر الصنف، ثم استلم المبلغ وسلّم الفاتورة الضريبية.',
  },
  finder: { en: 'Items', ar: 'الأصناف' },
  scanPlaceholder: { en: 'Scan a barcode, or type a name or SKU code', ar: 'امسح الباركود أو اكتب الاسم أو رمز الصنف' },
  scanLabel: { en: 'Barcode or item search', ar: 'الباركود أو البحث عن صنف' },
  addToCart: { en: 'Add', ar: 'إضافة' },
  categories: { en: 'Categories', ar: 'الفئات' },
  allCategories: { en: 'All', ar: 'الكل' },
  noMatch: { en: 'No item matches “{code}”', ar: 'لا يوجد صنف يطابق «{code}»' },
  severalMatch: { en: 'Several items match. Tap the one you want.', ar: 'عدة أصناف مطابقة. اختر الصنف المطلوب.' },
  nothingFound: { en: 'No items here', ar: 'لا توجد أصناف هنا' },
  nothingFoundBody: { en: 'Try another category or a shorter search.', ar: 'جرّب فئة أخرى أو بحثاً أقصر.' },
  emptyCatalog: { en: 'No items in the catalog yet', ar: 'لا توجد أصناف في الكتالوج بعد' },
  emptyCatalogBody: {
    en: 'Add the materials you sell, then receive stock against a purchase order, and they appear here.',
    ar: 'أضف المواد التي تبيعها، ثم استلم المخزون مقابل أمر شراء، وستظهر هنا.',
  },
  openCatalog: { en: 'Open the catalog', ar: 'فتح الكتالوج' },
  outOfStock: { en: 'Out of stock', ar: 'نفد المخزون' },
  perUnit: { en: 'per {unit}', ar: 'لكل {unit}' },
  stockOf: { en: '{qty} {unit} in stock', ar: 'المخزون {qty} {unit}' },
  cart: { en: 'Cart', ar: 'سلة البيع' },
  emptyCart: { en: 'The cart is empty', ar: 'السلة فارغة' },
  emptyCartBody: { en: 'Scan a barcode or tap an item to start the sale.', ar: 'امسح باركوداً أو اختر صنفاً لبدء البيع.' },
  clearCart: { en: 'Clear cart', ar: 'تفريغ السلة' },
  clearCartTitle: { en: 'Clear the cart?', ar: 'تفريغ السلة؟' },
  clearCartBody: { en: 'Every line, the customer and the payment details are removed. Nothing has been sold yet.', ar: 'تُحذف جميع البنود وبيانات العميل والسداد. لم يُسجَّل أي بيع بعد.' },
  customerOptional: { en: 'Customer (optional)', ar: 'العميل (اختياري)' },
  walkInPlaceholder: { en: 'Walk-in customer', ar: 'عميل نقدي' },
  buyerName: { en: 'Name on the invoice (optional)', ar: 'الاسم في الفاتورة (اختياري)' },
  pricesAt: { en: 'Prices:', ar: 'الأسعار:' },
  decrease: { en: 'One less', ar: 'إنقاص واحد' },
  increase: { en: 'One more', ar: 'زيادة واحد' },
  payment: { en: 'Payment', ar: 'السداد' },
  transfer: { en: 'Transfer', ar: 'تحويل' },
  tendered: { en: 'Cash received', ar: 'المبلغ المستلم' },
  tenderedHint: { en: 'Leave empty when the customer pays the exact amount.', ar: 'اتركه فارغاً إذا دفع العميل المبلغ بالضبط.' },
  exact: { en: 'Exact', ar: 'المبلغ بالضبط' },
  changeDue: { en: 'Change to give back', ar: 'الباقي للعميل' },
  reference: { en: 'Approval or transfer reference', ar: 'رقم الموافقة أو مرجع التحويل' },
  complete: { en: 'Complete sale', ar: 'إتمام البيع' },
  completed: { en: 'Sale {number} completed', ar: 'تم البيع {number}' },
  lastSale: { en: 'Sale {number} completed', ar: 'تم البيع {number}' },
  lastSaleChange: { en: 'Change', ar: 'الباقي' },
  dismiss: { en: 'Dismiss', ar: 'إخفاء' },
  today: { en: 'Today’s counter sales', ar: 'مبيعات المعرض اليوم' },
  todaySummary: { en: 'Sales: {count}. Net of VAT {amount}', ar: 'عدد المبيعات: {count}. الصافي قبل الضريبة {amount}' },
  noSalesToday: { en: 'No counter sale yet today', ar: 'لا توجد مبيعات من المعرض اليوم بعد' },
  noSalesTodayBody: { en: 'Completed sales appear here for reprints.', ar: 'تظهر المبيعات المكتملة هنا لإعادة الطباعة.' },
  time: { en: 'Time', ar: 'الوقت' },
  buyer: { en: 'Buyer', ar: 'المشتري' },
  void: { en: 'Void', ar: 'ملغاة' },
  tenderUnreadable: { en: 'Enter the cash received as an amount, for example 20 or 20.500.', ar: 'أدخل المبلغ المستلم رقماً، مثل 20 أو 20.500.' },
  shortcuts: { en: 'Keyboard: F9 completes the sale, F8 goes to the cash received.', ar: 'لوحة المفاتيح: F9 لإتمام البيع، وF8 للانتقال إلى المبلغ المستلم.' },
  toCart: { en: 'Go to cart', ar: 'الذهاب إلى السلة' },
  itemsInCart: { en: 'Lines in cart: {n}', ar: 'بنود السلة: {n}' },
});

type Method = 'cash' | 'card' | 'bank_transfer';
type CategoryFilter = SkuCategory | 'all';
const CART_ID = 'counter-cart';

export default function CounterPage() {
  const { tr, L, money, time } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const vat = useVat();
  const data = useConstruction();
  const isManager = useHasRole(CAN.manageSales);
  useDocumentTitle(tr(t.title));
  // A till: the kit's dialogs, labels, badges and alerts grow to the touch floor.
  useTouchUi();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [buyerName, setBuyerName] = useState('');
  const [method, setMethod] = useState<Method>('cash');
  const [tendered, setTendered] = useState<Baisa | null>(null);
  const [tenderUnreadable, setTenderUnreadable] = useState(false);
  const [reference, setReference] = useState('');
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSaleId, setLastSaleId] = useState<string | null>(null);
  const [print, setPrint] = useState<{ invoiceId: string; paper: 'a4' | 'receipt80' } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const tenderRef = useRef<HTMLDivElement>(null);

  const skuById = useMemo(() => indexById(data.skus), [data.skus]);
  const customers = useMemo(() => indexById(data.customers), [data.customers]);
  const customerOptions = useMemo(
    () =>
      data.customers
        .filter((customer) => customer.active && !customer.walkIn)
        .map((customer) => ({ value: customer.id, label: L(customer), hint: customer.phone })),
    [data.customers, L],
  );

  const preview = useMemo(
    () => previewSale(data, { ...(customerId ? { customerId } : {}), lines: toLineInputs(lines) }, vat),
    [data, customerId, lines, vat],
  );
  const rows = useMemo(() => previewByKey(lines, preview), [lines, preview]);
  const tier = preview.tier;
  const total = preview.totals.total;

  const tiles = useMemo(
    () =>
      data.skus.filter(
        (sku) =>
          sku.active &&
          (category === 'all' || sku.category === category) &&
          matchesSearch(`${sku.name_ar} ${sku.name_en} ${sku.code} ${sku.barcode} ${sku.units.map((u) => u.barcode ?? '').join(' ')}`, query),
      ),
    [data.skus, category, query],
  );

  /** Back to the scanner field once an overlay has given focus back (the next customer is already waiting). */
  const focusScan = () => window.setTimeout(() => scanRef.current?.focus({ preventScroll: true }), 0);

  /** Put one more of a SKU in the cart: a second scan of the same code increments its line. */
  const addSku = (sku: Sku, unit: Unit = sku.baseUnit) => {
    if (!sku.active) {
      toast.error(tr(errorMessage('sku_inactive')));
      return;
    }
    setError(null);
    setLines((current) => {
      const existing = current.find((line) => line.skuId === sku.id && line.unit === unit);
      if (existing) return current.map((line) => (line === existing ? { ...line, qty: roundQty((line.qty ?? 0) + 1) } : line));
      return [...current, lineForSku(sku, tier, unit, 1)];
    });
  };

  const submitScan = () => {
    const code = query.trim();
    if (!code) return;
    const exact = findSkuByBarcode(code, data);
    if (exact) {
      addSku(exact.sku, exact.unit.unit);
      setQuery('');
    } else if (tiles.length === 1) {
      addSku(tiles[0]!);
      setQuery('');
    } else if (tiles.length === 0) {
      toast.error(tr(t.noMatch, { code }));
    } else {
      toast.info(tr(t.severalMatch));
    }
    scanRef.current?.focus();
  };

  const patch = (key: string, change: Partial<LineDraft>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));

  const chooseCustomer = (id: string | null) => {
    setCustomerId(id);
    setLines((current) => repriceLines(current, skuById, (id ? customers.get(id)?.priceTier : undefined) ?? 'retail'));
  };

  const resetSale = () => {
    setLines([]);
    setCustomerId(null);
    setBuyerName('');
    setMethod('cash');
    setTendered(null);
    setTenderUnreadable(false);
    setReference('');
    setError(null);
  };

  const tenderShort = method === 'cash' && tendered !== null && tendered < total;
  const tenderBad = method === 'cash' && tenderUnreadable;
  const blocked = preview.customerError ?? preview.lineError ?? preview.stockError;
  const canComplete = lines.length > 0 && !blocked && !tenderShort && !tenderBad;
  // Beyond what a sales officer may give: the manager types a PIN (a signed-in manager is the approver).
  const needsPin = preview.discount.needsApproval && !isManager;

  /** Ring up the sale; returns the store's error code, or `null` when it went through. */
  const sell = (approval?: CreditApproval): string | null => {
    const result = counterSale({
      ...(customerId ? { customerId } : {}),
      ...(!customerId && buyerName.trim() ? { buyerName: buyerName.trim() } : {}),
      lines: toLineInputs(lines),
      payment: {
        method,
        ...(method !== 'cash' && reference.trim() ? { reference: reference.trim() } : {}),
        ...(method === 'cash' && tendered !== null ? { tendered } : {}),
      },
      ...(approval ? { approval } : {}),
    });
    if (!result.ok) return result.error;
    toast.success(tr(t.completed, { number: result.value.number }));
    resetSale();
    setApproving(false);
    setLastSaleId(result.value.id);
    setPrint({ invoiceId: result.value.id, paper: 'a4' });
    return null;
  };

  const complete = () => {
    if (!canComplete) return;
    if (needsPin) {
      setApproving(true);
      return;
    }
    const code = sell();
    if (code === 'discount_approval_required') setApproving(true);
    else if (code) setError(tr(errorMessage(code)));
  };

  // Keyboard at the till: F9 (or Ctrl+Enter) completes the sale, F8 jumps to the cash received.
  const completeRef = useRef(complete);
  completeRef.current = complete;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      if (event.key === 'F9' || ((event.ctrlKey || event.metaKey) && event.key === 'Enter')) {
        event.preventDefault();
        completeRef.current();
      } else if (event.key === 'F8') {
        event.preventDefault();
        tenderRef.current?.querySelector<HTMLInputElement>('input')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const today = todayISO();
  const todays = useMemo(
    () => data.invoices.filter((invoice) => invoice.kind === 'counter' && invoice.date === today).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    [data.invoices, today],
  );
  const summary = useMemo(() => todaySales(data, today), [data, today]);
  const lastSale = lastSaleId ? data.invoices.find((invoice) => invoice.id === lastSaleId) : undefined;
  const printInvoice = print ? data.invoices.find((invoice) => invoice.id === print.invoiceId) : undefined;

  const buyerOf = (invoice: SalesInvoice): string => {
    const customer = customers.get(invoice.customerId);
    return customer?.walkIn ? (invoice.buyerName ?? L(customer)) : L(customer);
  };

  const salesColumns: Column<SalesInvoice>[] = [
    {
      key: 'number',
      header: tr(common.number),
      cell: (invoice) => (
        <Link to={path(`sales/invoices/${invoice.id}`)} className="num font-medium text-accent-ink hover:underline">
          {invoice.number}
        </Link>
      ),
    },
    { key: 'time', hideBelowWidth: 640, header: tr(t.time), cell: (invoice) => <span className="num">{time(invoice.issuedAt)}</span> },
    { key: 'buyer', hideBelowWidth: 768, header: tr(t.buyer), cell: (invoice) => <span className="block max-w-40 truncate" dir="auto">{buyerOf(invoice)}</span> },
    {
      key: 'method',
      hideBelowWidth: 896,
      header: tr(common.paymentMethod),
      cell: (invoice) =>
        invoice.status === 'void' ? (
          <Badge size="sm" tone="neutral" icon={X}>
            {tr(t.void)}
          </Badge>
        ) : (
          tr(paymentMethodLabels[invoice.payments[0]?.method ?? 'cash'])
        ),
    },
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      cell: (invoice) => <Money value={invoice.totals.total} plain className={invoice.status === 'void' ? 'text-ink-3 line-through' : 'font-medium'} />,
      footer: (shown) => <Money value={shown.reduce((sum, invoice) => sum + (invoice.status === 'void' ? 0 : invoice.totals.total), 0)} plain />,
    },
    {
      key: 'print',
      header: tr(common.print),
      cell: (invoice) => (
        <IconButton
          icon={Printer}
          size="lg"
          className="touch-ui:size-12"
          label={tr(m.printInvoiceNo, { number: invoice.number })}
          onClick={() => setPrint({ invoiceId: invoice.id, paper: 'a4' })}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader title={tr(t.title)} subtitle={tr(t.subtitle)} />

      <div className="grid items-start gap-4 pb-20 lg:grid-cols-[minmax(0,1fr)_22rem] lg:pb-0 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title={tr(t.finder)}>
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                submitScan();
              }}
            >
              <Input
                ref={scanRef}
                inputSize="touch"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="done"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && query) {
                    event.preventDefault();
                    setQuery('');
                  }
                }}
                placeholder={tr(t.scanPlaceholder)}
                aria-label={tr(t.scanLabel)}
                leading={<ScanBarcode className="size-5" aria-hidden="true" />}
                data-testid="counter-scan"
              />
              <Button type="submit" size="touch" variant="outline" icon={Plus} className="shrink-0" disabled={!query.trim()}>
                {tr(t.addToCart)}
              </Button>
            </form>

            {/* One swipeable row on tablets and phones; wraps where there is room for it. */}
            <div
              className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] xl:flex-wrap xl:overflow-visible xl:pb-0 [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label={tr(t.categories)}
            >
              {(['all', ...SKU_CATEGORIES] as CategoryFilter[]).map((value) => (
                <Button
                  key={value}
                  size="lg"
                  variant={category === value ? 'outline' : 'secondary'}
                  aria-pressed={category === value}
                  className={cn('shrink-0', category === value && 'bg-accent-soft')}
                  onClick={() => setCategory(value)}
                  data-testid={`category-${value}`}
                >
                  {value === 'all' ? tr(t.allCategories) : tr(skuCategoryLabels[value])}
                </Button>
              ))}
            </div>

            {data.skus.length === 0 ? (
              // A new company file: nothing has been catalogued yet (no search or category can help).
              <EmptyState
                title={tr(t.emptyCatalog)}
                description={tr(t.emptyCatalogBody)}
                action={
                  <LinkButton to={path('catalog')} variant="outline" data-testid="counter-open-catalog">
                    {tr(t.openCatalog)}
                  </LinkButton>
                }
              />
            ) : tiles.length === 0 ? (
              <EmptyState title={tr(t.nothingFound)} description={tr(t.nothingFoundBody)} />
            ) : (
              <ul
                className="scrollbar-thin mt-3 grid max-h-[34rem] grid-cols-2 gap-2 overflow-y-auto overscroll-contain pe-1 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
                data-testid="counter-tiles"
              >
                {tiles.map((sku) => {
                  const out = sku.stockQty <= 0;
                  const unit = tr(unitLabels[sku.baseUnit]);
                  return (
                    <li key={sku.id}>
                      <button
                        type="button"
                        disabled={out}
                        onClick={() => addSku(sku)}
                        data-testid={`tile-${sku.code}`}
                        className={cn(
                          'flex h-full min-h-28 w-full flex-col justify-between gap-2 rounded-xl border border-line bg-surface p-3 text-start transition-colors',
                          out ? 'cursor-not-allowed opacity-60' : 'hover:border-accent hover:bg-accent-soft/40 active:bg-accent-soft',
                        )}
                      >
                        <span>
                          <span className="line-clamp-2 text-sm font-medium text-ink">{L(sku)}</span>
                          <span className="mt-0.5 block text-xs text-ink-2">
                            <span className="num">{sku.code}</span>
                          </span>
                        </span>
                        <span className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
                          <span className="text-sm">
                            <Money value={listPrice(sku, sku.baseUnit, tier) ?? 0} plain strong /> <span className="text-xs text-ink-2">{tr(t.perUnit, { unit })}</span>
                          </span>
                          {out ? (
                            <Badge tone="bad" size="sm">
                              {tr(t.outOfStock)}
                            </Badge>
                          ) : (
                            <span className="text-xs text-ink-2">{tr(t.stockOf, { qty: qtyText(sku.stockQty), unit })}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel
            title={tr(t.today)}
            subtitle={tr(t.todaySummary, { count: summary.counterCount, amount: money(summary.counter) })}
            padding="none"
          >
            <DataTable
              bare
              dense
              caption={tr(t.today)}
              columns={salesColumns}
              rows={todays}
              rowKey={(invoice) => invoice.id}
              pageSize={8}
              empty={<EmptyState icon={ReceiptText} title={tr(t.noSalesToday)} description={tr(t.noSalesTodayBody)} />}
            />
          </Panel>
        </div>

        <div id={CART_ID} className="flex min-w-0 scroll-mt-4 flex-col gap-4 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-11rem)]">
          {lastSale ? (
            <div className="rounded-lg border border-good/25 bg-good-soft p-3.5" role="status" data-testid="last-sale">
              <div className="flex items-start gap-2">
                <CircleCheck className="mt-0.5 size-[18px] shrink-0 text-good" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{tr(t.lastSale, { number: lastSale.number })}</p>
                  <p className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-ink-2">
                    <span>
                      {tr(common.total)} <Money value={lastSale.totals.total} strong className="text-ink" />
                    </span>
                    {lastSale.change !== undefined ? (
                      <span>
                        {tr(t.lastSaleChange)} <Money value={lastSale.change} strong className="text-ink" />
                      </span>
                    ) : null}
                  </p>
                </div>
                <IconButton icon={X} size="lg" className="touch-ui:size-12 -mt-1.5 -me-1.5" label={tr(t.dismiss)} onClick={() => setLastSaleId(null)} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="lg" className="touch-ui:h-12" icon={Printer} onClick={() => setPrint({ invoiceId: lastSale.id, paper: 'a4' })} data-testid="last-sale-print">
                  {tr(m.print)}
                </Button>
              </div>
            </div>
          ) : null}

          <Panel
            title={tr(t.cart)}
            actions={
              lines.length > 0 ? (
                <Button size="lg" variant="ghost" className="touch-ui:h-12" icon={Trash2} onClick={() => setConfirmClear(true)} data-testid="clear-cart">
                  {tr(t.clearCart)}
                </Button>
              ) : undefined
            }
            padding="none"
            className="flex min-h-0 flex-col"
            bodyClassName="flex min-h-0 flex-1 flex-col"
          >
            <div className="scrollbar-thin min-h-0 flex-1 lg:overflow-y-auto lg:overscroll-contain">
              {lines.length === 0 ? (
                <EmptyState icon={ShoppingCart} title={tr(t.emptyCart)} description={tr(t.emptyCartBody)} />
              ) : (
                <ul className="divide-y divide-line" data-testid="cart-lines">
                  {lines.map((line) => {
                    const sku = line.skuId ? skuById.get(line.skuId) : undefined;
                    if (!sku || !line.unit) return null;
                    return (
                      <CartLine
                        key={line.key}
                        line={line}
                        sku={sku}
                        row={rows.get(line.key)}
                        price={listPrice(sku, line.unit, tier)}
                        onChange={(change) => patch(line.key, change)}
                        onUnit={(unit) => patch(line.key, { unit, unitPrice: listPrice(sku, unit, tier), priceEdited: false })}
                        onRemove={() => setLines((current) => current.filter((item) => item.key !== line.key))}
                      />
                    );
                  })}
                </ul>
              )}

              <div className="flex flex-col gap-3 border-t border-line p-4">
                <Field label={tr(t.customerOptional)} error={preview.customerError && customerId ? tr(errorMessage(preview.customerError)) : undefined}>
                  <Combobox
                    options={customerOptions}
                    value={customerId}
                    onChange={chooseCustomer}
                    placeholder={tr(t.walkInPlaceholder)}
                    clearable
                    inputSize="touch"
                  />
                </Field>
                {customerId ? null : (
                  <Field label={tr(t.buyerName)}>
                    <Input inputSize="touch" value={buyerName} onChange={(event) => setBuyerName(event.target.value)} maxLength={80} name="buyerName" />
                  </Field>
                )}
                <p className="flex items-center gap-2 text-[13px] text-ink-2">
                  {tr(t.pricesAt)} <TierBadge tier={tier} size="sm" />
                </p>
              </div>

              {lines.length > 0 ? (
                <div className="flex flex-col gap-4 border-t border-line p-4">
                  <TotalsBlock totals={preview.totals} />

                  <fieldset className="flex flex-col gap-3">
                    <legend className="mb-2 text-sm font-semibold text-ink">{tr(t.payment)}</legend>
                    <SegmentedControl
                      block
                      size="touch"
                      label={tr(common.paymentMethod)}
                      value={method}
                      onChange={setMethod}
                      options={[
                        { value: 'cash', label: tr(paymentMethodLabels.cash), testId: 'pay-cash' },
                        { value: 'card', label: tr(paymentMethodLabels.card), testId: 'pay-card' },
                        { value: 'bank_transfer', label: tr(t.transfer), testId: 'pay-transfer' },
                      ]}
                    />
                    {method === 'cash' ? (
                      <>
                        <div ref={tenderRef}>
                          <Field
                            label={tr(t.tendered)}
                            hint={tenderShort || tenderBad ? undefined : tr(t.tenderedHint)}
                            error={tenderBad ? tr(t.tenderUnreadable) : tenderShort ? tr(errorMessage('insufficient_tender')) : undefined}
                          >
                            <MoneyInput
                              value={tendered}
                              onChange={setTendered}
                              onUnreadableChange={setTenderUnreadable}
                              inputSize="touch"
                              name="tendered"
                              aria-keyshortcuts="F8"
                            />
                          </Field>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button size="lg" className="touch-ui:h-12" onClick={() => setTendered(total)}>
                            {tr(t.exact)}
                          </Button>
                          {cashSuggestions(total).map((value) => (
                            <Button key={value} size="lg" className="touch-ui:h-12" onClick={() => setTendered(value)}>
                              <span className="num">{money(value)}</span>
                            </Button>
                          ))}
                        </div>
                        {tendered !== null && !tenderShort ? (
                          <p className="flex items-baseline justify-between gap-3 rounded-md bg-accent-soft px-3 py-2.5 text-accent-ink" data-testid="change-due">
                            <span className="text-sm font-medium">{tr(t.changeDue)}</span>
                            <Money value={tendered - total} strong className="text-lg" />
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <Field label={tr(t.reference)}>
                        <Input ltr inputSize="touch" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={40} name="reference" />
                      </Field>
                    )}
                  </fieldset>

                </div>
              ) : null}
            </div>

            {lines.length > 0 ? (
              <div className="flex flex-col gap-3 border-t border-line p-4">
                {preview.stockError ? <Alert tone="bad">{tr(errorMessage(preview.stockError))}</Alert> : null}
                {preview.discount.needsApproval ? (
                  <div data-testid="discount-needs-approval">
                    <Alert tone={isManager ? 'info' : 'warn'}>
                      {tr(isManager ? m.discountManagerNote : m.discountNeedsManager)}
                    </Alert>
                  </div>
                ) : null}
                {error ? <Alert tone="bad">{error}</Alert> : null}
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium text-ink-2">{tr(preview.totals.ratePct > 0 ? common.totalInclVat : common.total)}</span>
                  <Money value={total} strong className="text-xl" />
                </p>
                <Button
                  variant="primary"
                  size="touch"
                  block
                  icon={CircleCheck}
                  disabled={!canComplete}
                  onClick={complete}
                  aria-keyshortcuts="F9 Control+Enter"
                  data-testid="complete-sale"
                >
                  {tr(t.complete)}
                </Button>
                <p className="hidden text-center text-xs text-ink-2 touch-ui:text-[13px] lg:block">{tr(t.shortcuts)}</p>
              </div>
            ) : null}
          </Panel>
        </div>
      </div>

      {lines.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3 lg:hidden">
          <div className="min-w-0">
            <p className="text-xs text-ink-2">{tr(t.itemsInCart, { n: lines.length })}</p>
            <Money value={total} strong className="text-base" />
          </div>
          <Button variant="primary" size="lg" icon={ShoppingCart} onClick={() => scrollToInPage(document.getElementById(CART_ID))}>
            {tr(t.toCart)}
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmClear}
        tone="danger"
        title={tr(t.clearCartTitle)}
        message={tr(t.clearCartBody)}
        confirmLabel={tr(t.clearCart)}
        onConfirm={() => {
          resetSale();
          setConfirmClear(false);
          focusScan();
        }}
        onCancel={() => setConfirmClear(false)}
      />

      {printInvoice && print ? (
        <PrintPreview
          open
          onClose={() => {
            setPrint(null);
            focusScan();
          }}
          paper={print.paper}
          title={tr(print.paper === 'a4' ? m.invoiceNo : m.receiptNo, { number: printInvoice.number })}
          fileName={print.paper === 'a4' ? printInvoice.number : `${printInvoice.number}-receipt`}
          toolbar={
            <SegmentedControl
              size="md"
              label={tr(m.paperChoice)}
              value={print.paper}
              onChange={(paper) => setPrint({ invoiceId: printInvoice.id, paper })}
              options={[
                { value: 'a4', label: tr(m.paperA4), testId: 'paper-a4' },
                { value: 'receipt80', label: tr(m.paper80), testId: 'paper-80' },
              ]}
            />
          }
        >
          {print.paper === 'a4' ? (
            <InvoiceDocument invoice={printInvoice} customer={customers.get(printInvoice.customerId)} />
          ) : (
            <CounterReceipt invoice={printInvoice} customer={customers.get(printInvoice.customerId)} />
          )}
        </PrintPreview>
      ) : null}

      <DiscountApprovalDialog
        open={approving}
        onClose={() => setApproving(false)}
        check={preview.discount}
        onApprove={(approval) => sell(approval)}
      />
    </>
  );
}

interface CartLineProps {
  line: LineDraft;
  sku: Sku;
  row: SalePreviewLine | undefined;
  /** Tier price of the chosen unit. */
  price: Baisa | null;
  onChange: (change: Partial<LineDraft>) => void;
  onUnit: (unit: Unit) => void;
  onRemove: () => void;
}

/** One cart line: unit, quantity stepper, line discount, amount, and stock on hand with a clear refusal when it is exceeded. */
function CartLine({ line, sku, row, price, onChange, onUnit, onRemove }: CartLineProps) {
  const { tr, L, money } = useI18n();
  const unit = line.unit ?? sku.baseUnit;
  const unitName = tr(unitLabels[unit]);
  const units = unitsOf(sku);
  const qty = line.qty ?? 0;
  const short = Boolean(row && row.shortBy > 0);
  const onHand = row?.onHandInUnit ?? 0;
  const invalidQty = line.qty === null || line.qty <= 0;
  const name = L(sku);

  return (
    <li className="flex flex-col gap-2 p-4" data-testid={`cart-line-${sku.code}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">{name}</p>
          <p className="text-xs text-ink-2">
            <span className="num">{sku.code}</span>
            {price !== null ? (
              <>
                {' '}
                <span className="num">{money(price)}</span> {tr(t.perUnit, { unit: unitName })}
              </>
            ) : null}
          </p>
        </div>
        <IconButton icon={Trash2} size="lg" className="-mt-1 -me-1 touch-ui:size-12" label={`${tr(m.removeLine)}: ${name}`} onClick={onRemove} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {units.length > 1 ? (
          <Select
            className="w-28"
            inputSize="touch"
            value={unit}
            onChange={(value) => onUnit(value as Unit)}
            aria-label={`${tr(common.unit)}: ${name}`}
            options={units.map((u) => ({ value: u.unit, label: tr(unitLabels[u.unit]) }))}
          />
        ) : null}
        <div className="flex items-center gap-1">
          <IconButton
            icon={Minus}
            size="touch"
            variant="secondary"
            label={`${tr(t.decrease)}: ${name}`}
            disabled={qty <= 1}
            onClick={() => onChange({ qty: roundQty(Math.max(1, qty - 1)) })}
          />
          <NumberInput
            className="w-24"
            inputSize="touch"
            value={line.qty}
            onChange={(value) => onChange({ qty: value })}
            min={0}
            decimals={qtyDecimalsFor(unit)}
            invalid={invalidQty || short || Boolean(row?.error)}
            aria-label={`${tr(common.quantity)}: ${name}`}
          />
          <IconButton icon={Plus} size="touch" variant="secondary" label={`${tr(t.increase)}: ${name}`} onClick={() => onChange({ qty: roundQty(qty + 1) })} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-ink-2">{tr(common.discount)}</span>
        <NumberInput
          className="w-28"
          inputSize="touch"
          value={line.discountPct}
          onChange={(discountPct) => onChange({ discountPct })}
          min={0}
          max={100}
          decimals={2}
          suffix="%"
          placeholder="0"
          aria-label={`${tr(m.discountPct)}: ${name}`}
        />
        <p className="ms-auto text-base font-semibold text-ink" data-testid={`cart-amount-${sku.code}`}>
          {row?.line ? <Money value={row.line.amount} /> : <span className="text-ink-3">—</span>}
        </p>
      </div>

      {short ? (
        <p className="text-[13px] font-medium text-bad" role="alert">
          {tr(m.onlyOnHand, { qty: qtyText(onHand), unit: unitName })} {tr(errorMessage(`insufficient_stock:${sku.code}`))}
        </p>
      ) : invalidQty ? (
        <p className="text-[13px] font-medium text-bad" role="alert">
          {tr(m.enterQty)}
        </p>
      ) : row?.error ? (
        <p className="text-[13px] font-medium text-bad" role="alert">
          {tr(errorMessage(row.error))}
        </p>
      ) : (
        <p className="text-[13px] text-ink-2">{tr(m.onHandInUnit, { qty: qtyText(onHand), unit: unitName })}</p>
      )}
    </li>
  );
}
