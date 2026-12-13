/**
 * Price comparison of one SKU: every active supplier's offer side by side, cheapest first, with the best price
 * and the fastest delivery flagged; what the warehouse pays today (average and last purchase cost) for
 * reference; the value of an order of a chosen quantity with each supplier; a bar chart of the offers; and
 * "Create PO" which opens the purchase-order form with that supplier and the quantity filled in.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, PackageSearch, Scale, ShoppingCart, Timer, TriangleAlert, Zap } from 'lucide-react';
import { BarChart, ChartCard, chartTable, formatAxisOMR } from '@/core/charts';
import { daysBetween, todayISO } from '@/core/date';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { ratioPct } from '@/core/money';
import { useVat } from '@/core/settings';
import {
  Badge,
  Combobox,
  DataTable,
  EmptyState,
  Field,
  LinkButton,
  Money,
  NumberInput,
  Panel,
  SegmentedControl,
  StatTile,
  type Column,
} from '@/core/ui';
import {
  lowStockSkus,
  previewPurchase,
  pricePurchaseLine,
  stockStatus,
  stockStatusLabels,
  supplierPriceComparison,
  toBaseQty,
  unitLabels,
  unitsOf,
  useConstruction,
  vocab,
  type Sku,
  type SupplierOffer,
  type Unit,
} from '@/sectors/construction/data';
import { STOCK_LOOK } from '../../../shared/status';
import { Qty, SupplierName } from '../components/bits';
import { useDayCount, usePermissions, useUrlState } from '../hooks';
import { atLeast, poPrefillQuery, qtyText } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  pick: { en: 'Item to compare', ar: 'الصنف المراد مقارنته' },
  pickPlaceholder: { en: 'Search by name or SKU code', ar: 'ابحث بالاسم أو رمز الصنف' },
  lowStock: { en: 'Below minimum stock', ar: 'أصناف دون الحد الأدنى' },
  lowStockHint: { en: 'Pick one to see who can restock it', ar: 'اختر صنفاً لمعرفة من يستطيع توريده' },
  lowStockNone: { en: 'Every SKU is at or above its minimum stock.', ar: 'جميع الأصناف عند الحد الأدنى أو أعلى.' },
  onOrder: { en: 'On order {qty}', ar: 'قيد التوريد {qty}' },
  awaiting: { en: 'Awaiting approval {qty}', ar: 'بانتظار الاعتماد {qty}' },
  noOrder: { en: 'Nothing on order', ar: 'لا يوجد أمر شراء' },
  startTitle: { en: 'Choose an item to compare suppliers', ar: 'اختر صنفاً لمقارنة المورّدين' },
  startBody: {
    en: 'Search the catalog above, or pick one of the items that are below their minimum stock.',
    ar: 'ابحث في الأصناف أعلاه، أو اختر أحد الأصناف التي نزلت عن الحد الأدنى للمخزون.',
  },
  suggested: { en: 'Suggested order', ar: 'الكمية المقترحة للطلب' },
  onOrderLabel: { en: 'On approved orders', ar: 'على أوامر معتمدة' },
  awaitingLabel: { en: 'On orders awaiting approval', ar: 'على أوامر بانتظار الاعتماد' },
  openSku: { en: 'Open the SKU file', ar: 'فتح ملف الصنف' },
  bestPrice: { en: 'Best price', ar: 'أفضل سعر' },
  fastest: { en: 'Fastest delivery', ar: 'أسرع توريد' },
  avgCost: { en: 'Current average cost', ar: 'متوسط التكلفة الحالي' },
  lastCost: { en: 'Last purchase cost', ar: 'آخر تكلفة شراء' },
  lastFrom: { en: '{supplier}, {date}', ar: '{supplier}، {date}' },
  never: { en: 'Not purchased yet', ar: 'لم يُشترَ بعد' },
  bestBelowAvg: { en: 'The best offer is {pct} below it', ar: 'أفضل عرض أقل منه بـ {pct}' },
  bestAboveAvg: { en: 'The best offer is {pct} above it', ar: 'أفضل عرض أعلى منه بـ {pct}' },
  bestEqualsAvg: { en: 'The best offer matches it', ar: 'أفضل عرض يطابقه' },
  noOffers: { en: 'No offer', ar: 'لا يوجد عرض' },
  viewIn: { en: 'Show costs per', ar: 'عرض التكلفة لكل' },
  orderQty: { en: 'Order quantity', ar: 'كمية الطلب' },
  orderQtyHint: { en: 'Used for the order value column and the purchase order', ar: 'تُستخدم لحساب قيمة الطلب ولإنشاء أمر الشراء' },
  offers: { en: 'Supplier offers', ar: 'عروض المورّدين' },
  offersHint: { en: 'Cheapest first; costs before VAT', ar: 'الأرخص أولاً؛ التكاليف قبل الضريبة' },
  costPer: { en: 'Cost per {unit} (OMR)', ar: 'التكلفة لكل {unit} (ر.ع.)' },
  vsBest: { en: 'Against best', ar: 'مقارنةً بالأفضل' },
  aboveBest: { en: '+{pct}%', ar: '+{pct}%' },
  updated: { en: 'Price updated', ar: 'تحديث السعر' },
  stale: { en: 'Older than 90 days', ar: 'أقدم من 90 يوماً' },
  orderValue: { en: 'Order value (OMR)', ar: 'قيمة الطلب (ر.ع.)' },
  inclVat: { en: '{total} incl. VAT', ar: '{total} شاملة الضريبة' },
  belowMoq: { en: 'Below the minimum order', ar: 'أقل من الحد الأدنى للطلب' },
  createPo: { en: 'Create PO', ar: 'إنشاء أمر شراء' },
  createPoWith: { en: 'Create a purchase order with {supplier}', ar: 'إنشاء أمر شراء مع {supplier}' },
  noOffersTitle: { en: 'No supplier lists this item', ar: 'لا يوجد مورّد يدرج هذا الصنف' },
  noOffersBody: { en: 'Add it to a supplier’s price list to compare offers.', ar: 'أضفه إلى قائمة أسعار أحد المورّدين لمقارنة العروض.' },
  goSuppliers: { en: 'Open suppliers', ar: 'فتح المورّدين' },
  chartTitle: { en: 'Offers compared', ar: 'مقارنة العروض' },
  chartSubtitle: { en: 'Cost per {unit} before VAT, OMR', ar: 'التكلفة لكل {unit} قبل الضريبة، بالريال العُماني' },
  chartAria: { en: 'Bar chart of each supplier’s cost for this item', ar: 'مخطط أعمدة لتكلفة هذا الصنف لدى كل مورّد' },
  costSeries: { en: 'Unit cost', ar: 'تكلفة الوحدة' },
  reference: { en: 'Reference', ar: 'للمقارنة' },
});

interface OfferRow {
  offer: SupplierOffer;
  /** Cost of one of the viewed unit — what a purchase-order line in that unit would default to. */
  unitCost: number;
  orderValue: number;
  orderTotal: number;
  belowMoq: boolean;
  stale: boolean;
}

const STALE_DAYS = 90;

export function SingleComparison() {
  const { tr, L, date, money, num, lang } = useI18n();
  const { path } = useWorkspace();
  const vat = useVat();
  const data = useConstruction();
  const { canPurchase } = usePermissions();
  const dayCount = useDayCount();
  const [params, setUrl] = useUrlState();

  const skuId = params.get('sku');
  const comparison = useMemo(() => (skuId ? supplierPriceComparison(data, skuId) : undefined), [data, skuId]);
  const sku: Sku | undefined = comparison?.sku;
  const lowStock = useMemo(() => lowStockSkus(data), [data]);
  const lowRow = lowStock.find((row) => row.sku.id === skuId);

  const units = sku ? unitsOf(sku) : [];
  const unitParam = params.get('unit') as Unit | null;
  const unit: Unit | undefined = sku ? (units.some((u) => u.unit === unitParam) ? unitParam! : sku.baseUnit) : undefined;
  const qtyParam = Number(params.get('qty'));
  const defaultQty = sku ? (lowRow?.suggestedOrderQty ?? sku.reorderQty) : 0;
  /** Order quantity in base units — the unit the suppliers' minimum order quantities are in. */
  const baseQty = Number.isFinite(qtyParam) && qtyParam > 0 ? qtyParam : defaultQty;

  const skuOptions = useMemo(
    () =>
      data.skus
        .filter((s) => s.active || s.id === skuId)
        .map((s) => ({ value: s.id, label: L(s), hint: s.code }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [data.skus, skuId, L, lang],
  );

  const today = todayISO();
  const rows: OfferRow[] = useMemo(() => {
    if (!comparison || !sku || !unit) return [];
    return comparison.offers.map((offer) => {
      const perUnit = pricePurchaseLine(sku, { skuId: sku.id, unit, qty: 1 }, offer.unitCost);
      const order = previewPurchase(data, { supplierId: offer.supplier.id, lines: [{ skuId: sku.id, unit: sku.baseUnit, qty: baseQty }] }, vat);
      return {
        offer,
        unitCost: perUnit.ok ? perUnit.value.unitCost : offer.unitCost,
        orderValue: order.subtotal,
        orderTotal: order.total,
        belowMoq: baseQty < offer.minOrderQty,
        stale: daysBetween(offer.updatedAt, today) > STALE_DAYS,
      };
    });
  }, [comparison, sku, unit, data, baseQty, vat, today]);

  /** A reference cost (average, last purchase) expressed in the viewed unit. */
  const inUnit = (cost: number | undefined): number | undefined => {
    if (cost === undefined || !sku || !unit) return undefined;
    const priced = pricePurchaseLine(sku, { skuId: sku.id, unit, qty: 1 }, cost);
    return priced.ok ? priced.value.unitCost : undefined;
  };

  const unitLabel = unit ? tr(unitLabels[unit]) : '';
  const best = rows.find((row) => row.offer.isBestPrice);
  const fastest = rows.find((row) => row.offer.isFastest);
  const avgInUnit = inUnit(comparison?.avgCost);
  const lastInUnit = inUnit(comparison?.lastPurchaseCost);

  const poLink = (row: OfferRow) =>
    path(`purchase-orders?${poPrefillQuery({ supplierId: row.offer.supplier.id, items: [{ skuId: sku!.id, qty: atLeast(baseQty, row.offer.minOrderQty) }] })}`);

  const columns: Column<OfferRow>[] = [
    {
      key: 'supplier',
      header: tr(common.supplier),
      cell: (row) => (
        <div className="min-w-44">
          <SupplierName supplier={row.offer.supplier} link={canPurchase} className="font-medium" />
          <div className="mt-1 flex flex-wrap gap-1">
            {row.offer.isBestPrice ? (
              <Badge tone="good" icon={BadgeCheck} size="sm">
                {tr(t.bestPrice)}
              </Badge>
            ) : null}
            {row.offer.isFastest ? (
              <Badge tone="info" icon={Zap} size="sm">
                {tr(t.fastest)}
              </Badge>
            ) : null}
          </div>
        </div>
      ),
      sortValue: (row) => L(row.offer.supplier),
    },
    {
      key: 'cost',
      header: tr(t.costPer, { unit: unitLabel }),
      align: 'end',
      cell: (row) => <Money value={row.unitCost} plain strong />,
      sortValue: (row) => row.unitCost,
    },
    {
      key: 'vsBest',
      header: tr(t.vsBest),
      align: 'end',
      cell: (row) =>
        row.offer.isBestPrice ? <span className="text-ink-3">—</span> : <span className="num text-ink-2">{tr(t.aboveBest, { pct: num(row.offer.abovePct, 1) })}</span>,
      sortValue: (row) => row.offer.abovePct,
      hideBelow: 'md',
    },
    {
      key: 'moq',
      header: tr(vocab.minOrderQty),
      align: 'end',
      cell: (row) => <Qty value={row.offer.minOrderQty} unit={sku?.baseUnit} />,
      sortValue: (row) => row.offer.minOrderQty,
      hideBelow: 'md',
    },
    {
      key: 'lead',
      header: tr(vocab.leadTime),
      cell: (row) => <span className="whitespace-nowrap">{row.offer.leadTimeDays > 0 ? dayCount(row.offer.leadTimeDays) : tr(m.sameDay)}</span>,
      sortValue: (row) => row.offer.leadTimeDays,
    },
    {
      key: 'updated',
      header: tr(t.updated),
      cell: (row) => (
        <div className="flex flex-col items-start gap-1">
          <span className="tabular whitespace-nowrap">{date(row.offer.updatedAt)}</span>
          {row.stale ? (
            <Badge tone="warn" icon={Timer} size="sm">
              {tr(t.stale)}
            </Badge>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.offer.updatedAt,
      hideBelow: 'lg',
    },
    {
      key: 'value',
      header: tr(t.orderValue),
      align: 'end',
      cell: (row) => (
        <div>
          <Money value={row.orderValue} plain />
          <p className="text-xs text-ink-2">{tr(t.inclVat, { total: money(row.orderTotal) })}</p>
          {row.belowMoq ? (
            <p className="flex items-center justify-end gap-1 text-xs font-medium text-warn rtl:justify-start">
              <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
              {tr(t.belowMoq)}
            </p>
          ) : null}
        </div>
      ),
      sortValue: (row) => row.orderValue,
      hideBelow: 'sm',
    },
    ...(canPurchase
      ? [
          {
            key: 'action',
            header: tr(m.nextAction),
            cell: (row: OfferRow) => (
              <LinkButton
                size="sm"
                variant={row.offer.isBestPrice ? 'primary' : 'outline'}
                icon={ShoppingCart}
                to={poLink(row)}
                aria-label={tr(t.createPoWith, { supplier: L(row.offer.supplier) })}
              >
                {tr(t.createPo)}
              </LinkButton>
            ),
          } satisfies Column<OfferRow>,
        ]
      : []),
  ];

  const series = [{ id: 'cost', label: tr(t.costSeries) }];
  const chartData = rows.map((row) => ({ label: L(row.offer.supplier), values: { cost: row.unitCost } }));

  const avgDelta = best && avgInUnit ? ratioPct(best.unitCost - avgInUnit, avgInUnit) : undefined;
  const level = sku ? stockStatus(sku) : 'ok';

  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <Field label={tr(t.pick)}>
            <Combobox
              options={skuOptions}
              value={sku ? sku.id : null}
              onChange={(value) => setUrl({ sku: value, unit: null, qty: null })}
              placeholder={tr(t.pickPlaceholder)}
              clearable
            />
          </Field>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">{tr(t.lowStock)}</p>
            {lowStock.length === 0 ? (
              <p className="mt-1 text-[13px] text-ink-2">{tr(t.lowStockNone)}</p>
            ) : (
              <>
                <p className="mt-0.5 text-[13px] text-ink-2">{tr(t.lowStockHint)}</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {lowStock.map((row) => {
                    const selected = row.sku.id === skuId;
                    return (
                      <li key={row.sku.id}>
                        <button
                          type="button"
                          onClick={() => setUrl({ sku: row.sku.id, unit: null, qty: null })}
                          aria-pressed={selected}
                          data-testid={`low-stock-${row.sku.code}`}
                          className={`flex h-full flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-start transition-colors ${
                            selected ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong hover:bg-raised'
                          }`}
                        >
                          <span className="text-sm font-medium text-ink">{L(row.sku)}</span>
                          <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-ink-2">
                            <span className="num">{row.sku.code}</span>
                            <span className={row.status === 'out' ? 'font-medium text-bad' : 'font-medium text-warn'}>
                              {tr(vocab.onHand)} <span className="num">{`${qtyText(row.sku.stockQty)} / ${qtyText(row.sku.minStock)}`}</span>
                            </span>
                          </span>
                          <span className="text-xs text-ink-2">
                            {row.onOrderQty > 0
                              ? tr(t.onOrder, { qty: qtyText(row.onOrderQty) })
                              : row.awaitingApprovalQty > 0
                                ? tr(t.awaiting, { qty: qtyText(row.awaitingApprovalQty) })
                                : tr(t.noOrder)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </div>
      </Panel>

      {!sku || !comparison || !unit ? (
        <Panel>
          <EmptyState icon={PackageSearch} title={tr(t.startTitle)} description={tr(t.startBody)} />
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label={tr(t.bestPrice)}
              value={best ? <Money value={best.unitCost} /> : tr(t.noOffers)}
              hint={best ? L(best.offer.supplier) : undefined}
              icon={BadgeCheck}
              tone="good"
            />
            <StatTile
              label={tr(t.fastest)}
              value={fastest ? (fastest.offer.leadTimeDays > 0 ? dayCount(fastest.offer.leadTimeDays) : tr(m.sameDay)) : tr(t.noOffers)}
              hint={fastest ? L(fastest.offer.supplier) : undefined}
              icon={Zap}
              tone="info"
            />
            <StatTile
              label={tr(t.avgCost)}
              value={avgInUnit !== undefined ? <Money value={avgInUnit} /> : '—'}
              hint={
                avgDelta === undefined
                  ? undefined
                  : num(Math.abs(avgDelta), 1) === '0.0'
                    ? tr(t.bestEqualsAvg)
                    : tr(avgDelta < 0 ? t.bestBelowAvg : t.bestAboveAvg, { pct: ltr(`${num(Math.abs(avgDelta), 1)}%`) })
              }
              icon={Scale}
            />
            <StatTile
              label={tr(t.lastCost)}
              value={lastInUnit !== undefined ? <Money value={lastInUnit} /> : tr(t.never)}
              hint={
                comparison.lastPurchaseDate
                  ? tr(t.lastFrom, { supplier: comparison.lastSupplier ? L(comparison.lastSupplier) : tr(m.unknownSupplier), date: date(comparison.lastPurchaseDate) })
                  : undefined
              }
            />
          </div>

          <Panel>
            <div className="grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-end">
              <div className="min-w-0">
                <p className="text-base font-semibold text-ink">{L(sku)}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
                  <Link to={path(`catalog/${sku.id}`)} className="num text-accent-ink hover:underline" title={tr(t.openSku)}>
                    {sku.code}
                  </Link>
                  <span>
                    {tr(vocab.onHand)} <Qty value={sku.stockQty} unit={sku.baseUnit} className="font-medium text-ink" />
                  </span>
                  <span>
                    {tr(vocab.minStock)} <span className="num">{qtyText(sku.minStock)}</span>
                  </span>
                  {level !== 'ok' ? (
                    <Badge tone={STOCK_LOOK[level].tone} icon={STOCK_LOOK[level].icon} size="sm">
                      {tr(stockStatusLabels[level])}
                    </Badge>
                  ) : null}
                </p>
                {lowRow ? (
                  <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
                    <span>
                      {tr(t.suggested)} <Qty value={lowRow.suggestedOrderQty} unit={sku.baseUnit} className="font-medium text-ink" />
                    </span>
                    <span>
                      {tr(t.onOrderLabel)} <span className="num">{qtyText(lowRow.onOrderQty)}</span>
                    </span>
                    <span>
                      {tr(t.awaitingLabel)} <span className="num">{qtyText(lowRow.awaitingApprovalQty)}</span>
                    </span>
                  </p>
                ) : null}
              </div>
              {units.length > 1 ? (
                <div>
                  <p className="mb-1.5 text-[13px] text-ink-2">{tr(t.viewIn)}</p>
                  <SegmentedControl
                    label={tr(t.viewIn)}
                    value={unit}
                    onChange={(value) => setUrl({ unit: value === sku.baseUnit ? null : value })}
                    options={units.map((u) => ({ value: u.unit, label: tr(unitLabels[u.unit]), testId: `unit-${u.unit}` }))}
                  />
                </div>
              ) : null}
              <Field label={tr(t.orderQty)} hint={tr(t.orderQtyHint)} className="lg:w-56">
                <NumberInput
                  value={baseQty}
                  onChange={(value) => setUrl({ qty: value && value > 0 && value !== defaultQty ? String(value) : null })}
                  min={0}
                  decimals={4}
                  suffix={tr(unitLabels[sku.baseUnit])}
                  name="orderQty"
                />
              </Field>
            </div>
            {unit !== sku.baseUnit ? (
              <p className="mt-3 text-[13px] text-ink-2">
                <span className="num">1</span> {unitLabel} = <span className="num">{qtyText(toBaseQty(sku, 1, unit))}</span> {tr(unitLabels[sku.baseUnit])}
              </p>
            ) : null}
          </Panel>

          <Panel title={tr(t.offers)} subtitle={tr(t.offersHint)} padding="none" className="min-w-0">
              <DataTable
                bare
                caption={tr(t.offers)}
                columns={columns}
                rows={rows}
                rowKey={(row) => row.offer.price.id}
                pageSize={0}
                empty={
                  <EmptyState
                    icon={Scale}
                    title={tr(t.noOffersTitle)}
                    description={tr(t.noOffersBody)}
                    action={
                      canPurchase ? (
                        <LinkButton to={path('suppliers')} variant="primary">
                          {tr(t.goSuppliers)}
                        </LinkButton>
                      ) : undefined
                    }
                  />
                }
              />
          </Panel>

          {rows.length > 1 ? (
            <ChartCard
              title={tr(t.chartTitle)}
              subtitle={tr(t.chartSubtitle, { unit: unitLabel })}
              table={chartTable(chartData, series, { categoryHeader: tr(common.supplier), format: money })}
              footer={
                avgInUnit !== undefined ? (
                  <span>
                    {tr(t.reference)}: {tr(t.avgCost)} <Money value={avgInUnit} />
                    {lastInUnit !== undefined ? (
                      <>
                        {lang === 'ar' ? '، ' : ', '}
                        {tr(t.lastCost)} <Money value={lastInUnit} />
                      </>
                    ) : null}
                  </span>
                ) : undefined
              }
            >
              <BarChart
                data={chartData}
                series={series}
                orientation="horizontal"
                showValues
                legend={false}
                valueFormat={formatAxisOMR}
                tooltipFormat={money}
                ariaLabel={tr(t.chartAria)}
              />
            </ChartCard>
          ) : null}
        </>
      )}
    </div>
  );
}
