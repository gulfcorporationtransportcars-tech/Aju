/**
 * Basket comparison: several SKUs with quantities → the total each supplier asks for the items it can supply,
 * the cheapest single supplier for the whole basket and the cheapest split (each SKU from its best-priced
 * supplier), each with "Create PO" pre-filled. The basket lives in the address bar (`?basket=<skuId>:<qty>,…`).
 */
import { useMemo, useState } from 'react';
import { BadgeCheck, ListPlus, Plus, ShoppingBasket, ShoppingCart, Split, Trash2, TriangleAlert } from 'lucide-react';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { ratioPct } from '@/core/money';
import {
  Alert,
  Badge,
  Button,
  Combobox,
  DataTable,
  EmptyState,
  IconButton,
  LinkButton,
  Money,
  NumberInput,
  Panel,
  StatTile,
  type Column,
} from '@/core/ui';
import {
  basketComparison,
  lowStockSkus,
  unitLabels,
  useConstruction,
  type BasketComparison as Basket,
  type Sku,
  type Supplier,
} from '@/sectors/construction/data';
import { Qty, SupplierName } from '../components/bits';
import { useDayCount, usePermissions, useUrlState } from '../hooks';
import { indexById, poPrefillQuery } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  basket: { en: 'Basket', ar: 'سلة المشتريات' },
  basketHint: { en: 'Quantities are in each item’s base unit', ar: 'الكميات بالوحدة الأساسية لكل صنف' },
  addPlaceholder: { en: 'Add an item by name or SKU code', ar: 'أضف صنفاً بالاسم أو رمز الصنف' },
  addItem: { en: 'Add to basket', ar: 'إضافة إلى السلة' },
  addLowStock: { en: 'Add low-stock items ({n})', ar: 'إضافة الأصناف الناقصة ({n})' },
  clear: { en: 'Empty the basket', ar: 'تفريغ السلة' },
  qtyFor: { en: 'Quantity of {item}', ar: 'كمية {item}' },
  remove: { en: 'Remove {item} from the basket', ar: 'حذف {item} من السلة' },
  emptyTitle: { en: 'The basket is empty', ar: 'السلة فارغة' },
  emptyBody: {
    en: 'Add the items you need to buy and their quantities to see which supplier, or which split between suppliers, costs least.',
    ar: 'أضف الأصناف المطلوب شراؤها وكمياتها لمعرفة المورّد الأقل تكلفة، أو أفضل توزيع بين المورّدين.',
  },
  cheapestSingle: { en: 'Cheapest single supplier', ar: 'أرخص مورّد واحد' },
  singleHint: { en: '{supplier}, delivery within {lead}', ar: '{supplier}، التوريد خلال {lead}' },
  noSingle: { en: 'None', ar: 'لا يوجد' },
  noSingleHint: { en: 'No supplier lists every item; use the split', ar: 'لا يوجد مورّد يدرج جميع الأصناف؛ استخدم التوزيع' },
  savingNone: { en: 'Nothing to compare the split with', ar: 'لا يوجد ما يُقارن به التوزيع' },
  cheapestSplit: { en: 'Cheapest split', ar: 'أرخص توزيع' },
  splitHint: { en: 'Suppliers: {n}', ar: 'عدد المورّدين: {n}' },
  splitHintOne: { en: 'All from one supplier', ar: 'الكل من مورّد واحد' },
  saving: { en: 'Saving by splitting', ar: 'الوفر عند التوزيع' },
  savingHint: { en: '{pct} less than the single supplier', ar: 'أقل بـ {pct} من المورّد الواحد' },
  noSaving: { en: 'The single supplier is already the cheapest', ar: 'المورّد الواحد هو الأرخص أصلاً' },
  bySupplier: { en: 'Total per supplier', ar: 'الإجمالي لكل مورّد' },
  bySupplierHint: { en: 'For the items each supplier lists; costs before VAT', ar: 'للأصناف التي يدرجها كل مورّد؛ التكاليف قبل الضريبة' },
  covers: { en: 'Items covered', ar: 'الأصناف المتوفرة' },
  coversOf: { en: '{n} / {total}', ar: '{n} / {total}' },
  coversAll: { en: 'Whole basket', ar: 'السلة كاملة' },
  cheapest: { en: 'Cheapest overall', ar: 'الأرخص إجمالاً' },
  totalOmr: { en: 'Total (OMR)', ar: 'الإجمالي (ر.ع.)' },
  slowest: { en: 'Longest lead time', ar: 'أطول مدة توريد' },
  createPo: { en: 'Create PO', ar: 'إنشاء أمر شراء' },
  createPoWith: { en: 'Create a purchase order with {supplier}', ar: 'إنشاء أمر شراء مع {supplier}' },
  splitPanel: { en: 'Cheapest split, item by item', ar: 'أرخص توزيع، صنفاً بصنف' },
  splitPanelHint: { en: 'Each item from the supplier with the lowest cost', ar: 'كل صنف من المورّد الأقل تكلفة' },
  bestSupplier: { en: 'Best-priced supplier', ar: 'المورّد الأفضل سعراً' },
  costPerBase: { en: 'Unit cost (OMR)', ar: 'تكلفة الوحدة (ر.ع.)' },
  unsupplied: { en: 'No active supplier lists: {items}', ar: 'لا يوجد مورّد نشط يدرج: {items}' },
  unsuppliedTitle: { en: 'Some items have no offer', ar: 'بعض الأصناف بلا عروض' },
  ordersToRaise: { en: 'Purchase orders for this split', ar: 'أوامر الشراء لهذا التوزيع' },
  itemsCount: { en: 'Items: {n}', ar: 'عدد الأصناف: {n}' },
});

interface BasketItem {
  skuId: string;
  qty: number;
}

function readBasket(raw: string | null): BasketItem[] {
  const items: BasketItem[] = [];
  for (const part of (raw ?? '').split(',')) {
    const [skuId, qty] = part.split(':');
    const parsed = Number(qty);
    if (skuId && Number.isFinite(parsed) && parsed > 0 && !items.some((item) => item.skuId === skuId)) items.push({ skuId, qty: parsed });
  }
  return items;
}

const writeBasket = (items: readonly BasketItem[]): string | null => (items.length > 0 ? items.map((item) => `${item.skuId}:${item.qty}`).join(',') : null);

type SupplierTotal = Basket['suppliers'][number];
type SplitLine = Basket['split']['lines'][number];

export function BasketComparison() {
  const { tr, L, num, lang } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const { canPurchase } = usePermissions();
  const dayCount = useDayCount();
  const [params, setUrl] = useUrlState();
  const [pickId, setPickId] = useState<string | null>(null);

  const skus = useMemo(() => indexById(data.skus), [data.skus]);
  const raw = params.get('basket');
  const items = useMemo(() => readBasket(raw).filter((item) => skus.has(item.skuId)), [raw, skus]);
  const setItems = (next: readonly BasketItem[]) => setUrl({ basket: writeBasket(next) });

  const inBasket = useMemo(() => new Set(items.map((item) => item.skuId)), [items]);
  const options = useMemo(
    () =>
      data.skus
        .filter((sku) => sku.active && !inBasket.has(sku.id))
        .map((sku) => ({ value: sku.id, label: L(sku), hint: sku.code }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [data.skus, inBasket, L, lang],
  );
  const lowStock = useMemo(() => lowStockSkus(data).filter((row) => !inBasket.has(row.sku.id)), [data, inBasket]);

  const add = (sku: Sku) => setItems([...items, { skuId: sku.id, qty: sku.reorderQty > 0 ? sku.reorderQty : 1 }]);
  const addPicked = () => {
    const sku = pickId ? skus.get(pickId) : undefined;
    if (!sku) return;
    add(sku);
    setPickId(null);
  };

  const basket = useMemo(() => basketComparison(data, items), [data, items]);
  const single = basket.suppliers.find((row) => row.coversAll);
  const splitSuppliers = useMemo(() => {
    const groups = new Map<string, { supplier: Supplier; lines: SplitLine[]; total: number }>();
    for (const line of basket.split.lines) {
      const group = groups.get(line.supplier.id) ?? { supplier: line.supplier, lines: [], total: 0 };
      group.lines.push(line);
      group.total += line.amount;
      groups.set(line.supplier.id, group);
    }
    return [...groups.values()].sort((a, b) => b.total - a.total);
  }, [basket.split.lines]);
  const saving = single && basket.split.unsupplied.length === 0 ? single.total - basket.split.total : 0;

  const poLink = (supplierId: string, lines: readonly { skuId: string; qty: number }[]) =>
    path(`purchase-orders?${poPrefillQuery({ supplierId, items: lines.map((line) => ({ skuId: line.skuId, qty: line.qty })) })}`);

  const supplierColumns: Column<SupplierTotal>[] = [
    {
      key: 'supplier',
      header: tr(common.supplier),
      cell: (row) => (
        <div className="min-w-44">
          <SupplierName supplier={row.supplier} link={canPurchase} className="font-medium" />
          <div className="mt-1 flex flex-wrap gap-1">
            {row.coversAll ? (
              <Badge tone="info" size="sm" icon={false}>
                {tr(t.coversAll)}
              </Badge>
            ) : null}
            {basket.cheapestSingle?.id === row.supplier.id ? (
              <Badge tone="good" icon={BadgeCheck} size="sm">
                {tr(t.cheapest)}
              </Badge>
            ) : null}
          </div>
        </div>
      ),
      sortValue: (row) => L(row.supplier),
    },
    {
      key: 'covered',
      header: tr(t.covers),
      align: 'end',
      cell: (row) => <span className="num">{tr(t.coversOf, { n: row.covered, total: items.length })}</span>,
      sortValue: (row) => row.covered,
    },
    {
      key: 'total',
      header: tr(t.totalOmr),
      align: 'end',
      cell: (row) => <Money value={row.total} plain strong />,
      sortValue: (row) => row.total,
    },
    {
      key: 'lead',
      header: tr(t.slowest),
      cell: (row) => <span className="whitespace-nowrap">{row.maxLeadTimeDays > 0 ? dayCount(row.maxLeadTimeDays) : tr(m.sameDay)}</span>,
      sortValue: (row) => row.maxLeadTimeDays,
      hideBelow: 'md',
    },
    ...(canPurchase
      ? [
          {
            key: 'action',
            header: tr(m.nextAction),
            cell: (row: SupplierTotal) => (
              <LinkButton
                size="sm"
                variant={basket.cheapestSingle?.id === row.supplier.id ? 'primary' : 'outline'}
                icon={ShoppingCart}
                to={poLink(row.supplier.id, row.lines)}
                aria-label={tr(t.createPoWith, { supplier: L(row.supplier) })}
              >
                {tr(t.createPo)}
              </LinkButton>
            ),
          } satisfies Column<SupplierTotal>,
        ]
      : []),
  ];

  const splitColumns: Column<SplitLine>[] = [
    {
      key: 'item',
      header: tr(m.item),
      cell: (line) => {
        const sku = skus.get(line.skuId);
        return (
          <div className="min-w-40">
            <p className="font-medium text-ink">{L(sku)}</p>
            <p className="text-[13px] text-ink-2">
              <span className="num">{sku?.code}</span>
            </p>
          </div>
        );
      },
    },
    { key: 'qty', header: tr(common.quantity), align: 'end', cell: (line) => <Qty value={line.qty} unit={skus.get(line.skuId)?.baseUnit} /> },
    { key: 'supplier', header: tr(t.bestSupplier), cell: (line) => <SupplierName supplier={line.supplier} link={canPurchase} /> },
    { key: 'cost', header: tr(t.costPerBase), align: 'end', cell: (line) => <Money value={line.unitCost} plain />, hideBelow: 'md' },
    {
      key: 'amount',
      header: tr(m.amountOmr),
      align: 'end',
      cell: (line) => <Money value={line.amount} plain strong />,
      footer: <Money value={basket.split.total} plain />,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={tr(t.basket)}
        subtitle={tr(t.basketHint)}
        actions={
          <>
            {lowStock.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                icon={ListPlus}
                onClick={() => setItems([...items, ...lowStock.map((row) => ({ skuId: row.sku.id, qty: row.suggestedOrderQty }))])}
                data-testid="basket-add-low-stock"
              >
                {tr(t.addLowStock, { n: lowStock.length })}
              </Button>
            ) : null}
            {items.length > 0 ? (
              <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setItems([])} data-testid="basket-clear">
                {tr(t.clear)}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Combobox
              className="min-w-56 flex-1 sm:max-w-md"
              options={options}
              value={pickId}
              onChange={setPickId}
              placeholder={tr(t.addPlaceholder)}
              aria-label={tr(t.addPlaceholder)}
            />
            <Button icon={Plus} onClick={addPicked} disabled={!pickId} data-testid="basket-add">
              {tr(t.addItem)}
            </Button>
          </div>

          {items.length === 0 ? (
            <EmptyState icon={ShoppingBasket} title={tr(t.emptyTitle)} description={tr(t.emptyBody)} />
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {items.map((item, index) => {
                const sku = skus.get(item.skuId)!;
                return (
                  <li key={item.skuId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_12rem_auto]" data-testid={`basket-item-${index}`}>
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <p className="truncate text-sm font-medium text-ink">{L(sku)}</p>
                      <p className="text-[13px] text-ink-2">
                        <span className="num">{sku.code}</span>
                      </p>
                    </div>
                    <NumberInput
                      value={item.qty}
                      onChange={(value) => {
                        if (value && value > 0) setItems(items.map((other) => (other.skuId === item.skuId ? { ...other, qty: value } : other)));
                      }}
                      min={0}
                      decimals={4}
                      suffix={tr(unitLabels[sku.baseUnit])}
                      aria-label={tr(t.qtyFor, { item: L(sku) })}
                    />
                    <IconButton icon={Trash2} label={tr(t.remove, { item: L(sku) })} onClick={() => setItems(items.filter((other) => other.skuId !== item.skuId))} />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Panel>

      {items.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatTile
              label={tr(t.cheapestSingle)}
              value={single ? <Money value={single.total} /> : tr(t.noSingle)}
              hint={
                single
                  ? tr(t.singleHint, { supplier: L(single.supplier), lead: single.maxLeadTimeDays > 0 ? dayCount(single.maxLeadTimeDays) : tr(m.sameDay) })
                  : tr(t.noSingleHint)
              }
              icon={BadgeCheck}
              tone={single ? 'good' : 'warn'}
            />
            <StatTile
              label={tr(t.cheapestSplit)}
              value={<Money value={basket.split.total} />}
              hint={splitSuppliers.length === 1 ? tr(t.splitHintOne) : tr(t.splitHint, { n: splitSuppliers.length })}
              icon={Split}
            />
            <StatTile
              label={tr(t.saving)}
              value={single ? <Money value={saving} /> : '—'}
              hint={single && saving > 0 ? tr(t.savingHint, { pct: ltr(`${num(ratioPct(saving, single.total), 1)}%`) }) : single ? tr(t.noSaving) : tr(t.savingNone)}
            />
          </div>

          {basket.split.unsupplied.length > 0 ? (
            <Alert tone="warn" icon={TriangleAlert} title={tr(t.unsuppliedTitle)}>
              {tr(t.unsupplied, {
                items: basket.split.unsupplied.map((skuId) => skus.get(skuId)?.code ?? skuId).join(lang === 'ar' ? '، ' : ', '),
              })}
            </Alert>
          ) : null}

          <Panel title={tr(t.bySupplier)} subtitle={tr(t.bySupplierHint)} padding="none">
            <DataTable bare caption={tr(t.bySupplier)} columns={supplierColumns} rows={basket.suppliers} rowKey={(row) => row.supplier.id} pageSize={0} />
          </Panel>

          <Panel title={tr(t.splitPanel)} subtitle={tr(t.splitPanelHint)} padding="none">
            <DataTable bare caption={tr(t.splitPanel)} columns={splitColumns} rows={basket.split.lines} rowKey={(line) => line.skuId} pageSize={0} />
            {canPurchase && splitSuppliers.length > 0 ? (
              <div className="border-t border-line px-4 py-3">
                <p className="text-[13px] font-medium text-ink">{tr(t.ordersToRaise)}</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {splitSuppliers.map((group) => (
                    <li key={group.supplier.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">{L(group.supplier)}</p>
                        <p className="text-[13px] text-ink-2">
                          {tr(t.itemsCount, { n: group.lines.length })}
                          {lang === 'ar' ? '، ' : ', '}
                          <Money value={group.total} />
                        </p>
                      </div>
                      <LinkButton
                        size="sm"
                        variant="outline"
                        icon={ShoppingCart}
                        to={poLink(group.supplier.id, group.lines)}
                        aria-label={tr(t.createPoWith, { supplier: L(group.supplier) })}
                      >
                        {tr(t.createPo)}
                      </LinkButton>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Panel>
        </>
      ) : null}
    </div>
  );
}
