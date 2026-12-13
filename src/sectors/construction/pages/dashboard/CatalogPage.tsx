/**
 * Multi-unit SKU catalog and warehouse stock: category chips, a "below minimum" toggle and a search box that
 * a barcode scanner can type into (an exact barcode or SKU code opens that SKU file on Enter). The register
 * shows units, stock on hand against the minimum, prices and — for the people who answer for the stock — the
 * average cost and stock value. The manager and the storekeeper add and edit SKUs and post stock adjustments.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Ban, Boxes, Ellipsis, FileText, PackageX, Pencil, Plus, ScanBarcode, TriangleAlert, Warehouse } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle, useMediaQuery } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import {
  Badge,
  Button,
  DataTable,
  DropdownMenu,
  EmptyState,
  IconButton,
  Money,
  PageHeader,
  SearchInput,
  StatTile,
  Switch,
  matchesSearch,
  useToast,
  type Column,
  type MenuItem,
} from '@/core/ui';
import {
  SKU_CATEGORIES,
  findSkuByBarcode,
  fromBaseQty,
  skuCategoryLabels,
  skuStockValue,
  stockStatus,
  stockStatusLabels,
  unitLabels,
  useConstruction,
  vocab,
  type Sku,
  type SkuCategory,
} from '@/sectors/construction/data';
import { Qty, StockStatusBadge } from './components/bits';
import { SkuFormModal } from './components/SkuFormModal';
import { StockAdjustModal } from './components/StockAdjustModal';
import { usePermissions } from './hooks';
import { csvAmount, csvQty, isSkuCategory, mainAltUnit, qtyText, skuSearchText } from './lib';
import { m } from './messages';

type FormTarget = { mode: 'add' } | { mode: 'edit'; sku: Sku };
type AdjustTarget = { skuId?: string };

export default function CatalogPage() {
  const { tr, L, lang, num } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const { canManageCatalog, canAdjustStock, canSeeCost } = usePermissions();
  const skus = useConstruction((state) => state.skus);
  const [params, setParams] = useQueryParams();
  const finePointer = useMediaQuery('(pointer: fine)');
  useDocumentTitle(tr(vocab.catalog));

  const categoryParam = params.get('category');
  const category = isSkuCategory(categoryParam, SKU_CATEGORIES) ? categoryParam : null;
  const lowOnly = params.get('low') === '1';
  const showInactive = params.get('inactive') === '1';
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<FormTarget | null>(null);
  const [adjust, setAdjust] = useState<AdjustTarget | null>(null);

  const inactiveCount = useMemo(() => skus.filter((sku) => !sku.active).length, [skus]);
  // The SKUs the toggles leave in view — the chips count these per category.
  const inScope = useMemo(
    () => skus.filter((sku) => (showInactive || sku.active) && (!lowOnly || sku.stockQty < sku.minStock)),
    [skus, showInactive, lowOnly],
  );
  const rows = useMemo(
    () => inScope.filter((sku) => (!category || sku.category === category) && matchesSearch(skuSearchText(sku), query)),
    [inScope, category, query],
  );
  const countByCategory = useMemo(() => {
    const counts = new Map<SkuCategory, number>();
    for (const sku of inScope) counts.set(sku.category, (counts.get(sku.category) ?? 0) + 1);
    return counts;
  }, [inScope]);

  const figures = useMemo(() => {
    const active = skus.filter((sku) => sku.active);
    return {
      active: active.length,
      inStock: active.filter((sku) => sku.stockQty > 0).length,
      low: active.filter((sku) => sku.stockQty < sku.minStock).length,
      out: active.filter((sku) => sku.stockQty <= 0).length,
      value: skus.reduce((sum, sku) => sum + skuStockValue(sku), 0),
    };
  }, [skus]);

  const open = (sku: Sku) => navigate(path(`catalog/${sku.id}`));

  /** Enter in the search box — what a barcode scanner sends after the code. */
  const submitScan = (event: FormEvent) => {
    event.preventDefault();
    const code = query.trim();
    if (!code) return;
    const exact = findSkuByBarcode(code, { skus });
    if (exact) {
      open(exact.sku);
      return;
    }
    if (rows.length === 1) {
      open(rows[0]!);
      return;
    }
    if (rows.length === 0) toast.error(tr(m.noMatchCode, { code: ltr(code) }));
  };

  const clearFilters = () => {
    setQuery('');
    setParams({ category: '', low: '', inactive: '' });
  };
  const filtered = category !== null || lowOnly || query.trim() !== '';

  const columns = useMemo<Column<Sku>[]>(() => {
    const otherLang = lang === 'ar' ? 'en' : 'ar';
    const list: Column<Sku>[] = [
      {
        key: 'code',
        header: tr(m.colCodeBarcode),
        cell: (sku) => (
          <span className="flex flex-col items-start">
            <span className="num font-medium whitespace-nowrap">{sku.code}</span>
            <span className="num text-xs text-ink-2">{sku.barcode}</span>
          </span>
        ),
        sortValue: (sku) => sku.code,
        footer: canSeeCost ? <span className="font-semibold">{tr(common.total)}</span> : undefined,
        // On a phone the code moves under the name, so the stock figures stay in view.
        hideBelow: 'sm',
      },
      {
        key: 'name',
        header: tr(m.colSku),
        cell: (sku) => (
          <span className="flex max-w-72 min-w-44 flex-col items-start gap-0.5">
            <span className="font-medium text-ink">{L(sku)}</span>
            <span className="text-[13px] text-ink-2">
              <bdi lang={otherLang}>{otherLang === 'ar' ? sku.name_ar : sku.name_en}</bdi>
            </span>
            <span className="num text-xs text-ink-2 sm:hidden">{sku.code}</span>
            {sku.active ? null : (
              <span>
                <Badge size="sm" icon={Ban}>
                  {tr(common.inactive)}
                </Badge>
              </span>
            )}
          </span>
        ),
        sortValue: (sku) => L(sku),
        footer: canSeeCost ? <span className="font-semibold sm:hidden">{tr(common.total)}</span> : undefined,
      },
      {
        key: 'category',
        hideBelowWidth: 1024,
        header: tr(m.colCategoryBin),
        cell: (sku) => (
          <span className="flex flex-col items-start">
            <span className="whitespace-nowrap">{tr(skuCategoryLabels[sku.category])}</span>
            {sku.bin ? (
              <span className="text-xs text-ink-2" dir="auto">
                {sku.bin}
              </span>
            ) : null}
          </span>
        ),
        sortValue: (sku) => `${SKU_CATEGORIES.indexOf(sku.category)}`.padStart(2, '0') + sku.bin,
        hideBelow: 'lg',
      },
      {
        key: 'units',
        hideBelowWidth: 1024,
        header: tr(m.colUnits),
        cell: (sku) => (
          <span className="flex flex-col items-start">
            <span>{tr(unitLabels[sku.baseUnit])}</span>
            {sku.units.map((unit) => (
              <span key={unit.unit} className="text-xs whitespace-nowrap text-ink-2">
                {tr(m.unitEquals, { unit: tr(unitLabels[unit.unit]), factor: ltr(qtyText(unit.factor)), base: tr(unitLabels[sku.baseUnit]) })}
              </span>
            ))}
          </span>
        ),
        hideBelow: 'md',
      },
      {
        key: 'onHand',
        header: tr(vocab.onHand),
        align: 'end',
        cell: (sku) => {
          const alt = mainAltUnit(sku);
          return (
            <span className="flex flex-col ltr:items-end rtl:items-start">
              <Qty value={sku.stockQty} unit={sku.baseUnit} strong />
              {alt ? <Qty value={fromBaseQty(sku, sku.stockQty, alt.unit)} unit={alt.unit} className="text-xs text-ink-2" /> : null}
            </span>
          );
        },
        sortValue: (sku) => sku.stockQty,
      },
      {
        key: 'status',
        header: tr(m.colStatusMin),
        cell: (sku) => (
          <span className="flex flex-col items-start gap-1">
            <StockStatusBadge status={stockStatus(sku)} size="sm" />
            <span className="text-xs whitespace-nowrap text-ink-2">
              {tr(m.minimumOf, { qty: ltr(qtyText(sku.minStock)) })}
            </span>
          </span>
        ),
        // Most depleted first: nothing on hand, then the lowest cover of the minimum.
        sortValue: (sku) => (sku.stockQty <= 0 ? -1 : sku.minStock > 0 ? sku.stockQty / sku.minStock : Number.MAX_SAFE_INTEGER),
      },
    ];
    if (canSeeCost) {
      list.push({
        key: 'avgCost',
        header: tr(m.colAvgCost),
        align: 'end',
        cell: (sku) => <Money value={sku.avgCost} plain />,
        sortValue: (sku) => sku.avgCost,
        hideBelow: 'sm',
      });
    }
    list.push({
      key: 'prices',
      header: tr(m.colPrices),
      align: 'end',
      cell: (sku) => (
        <span className="flex flex-col ltr:items-end rtl:items-start">
          <Money value={sku.retailPrice} plain className="font-medium" />
          <Money value={sku.wholesalePrice} plain className="text-ink-2" />
        </span>
      ),
      sortValue: (sku) => sku.retailPrice,
    });
    if (canSeeCost) {
      list.push({
        key: 'value',
        header: tr(vocab.stockValue),
        align: 'end',
        cell: (sku) => <Money value={skuStockValue(sku)} plain />,
        sortValue: (sku) => skuStockValue(sku),
        footer: (shown) => <Money value={shown.reduce((sum, sku) => sum + skuStockValue(sku), 0)} plain />,
      });
    }
    if (canManageCatalog || canAdjustStock) {
      list.push({
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: (sku) => {
          const items: MenuItem[] = [
            { id: 'open', label: tr(m.openSku), icon: FileText, onSelect: () => navigate(path(`catalog/${sku.id}`)) },
            { id: 'edit', label: tr(m.editSku), icon: Pencil, onSelect: () => setForm({ mode: 'edit', sku }), hidden: !canManageCatalog, testId: 'row-edit' },
            { id: 'adjust', label: tr(m.adjustStock), icon: ArrowLeftRight, onSelect: () => setAdjust({ skuId: sku.id }), hidden: !canAdjustStock, testId: 'row-adjust' },
          ];
          return (
            <DropdownMenu
              label={tr(m.rowActions, { code: sku.code })}
              align="end"
              items={items}
              trigger={<IconButton icon={Ellipsis} size="sm" label={tr(m.rowActions, { code: sku.code })} data-testid={`row-actions-${sku.code}`} />}
            />
          );
        },
      });
    }
    return list;
  }, [tr, L, lang, canSeeCost, canManageCatalog, canAdjustStock, navigate, path]);

  const csvHeaders = [
    tr(vocab.skuCode),
    tr(vocab.barcode),
    tr(common.nameAr),
    tr(common.nameEn),
    tr(common.category),
    tr(vocab.bin),
    tr(vocab.baseUnit),
    tr(m.csvAltUnits),
    tr(vocab.onHand),
    tr(vocab.minStock),
    tr(vocab.reorderQty),
    tr(m.colStockStatus),
    ...(canSeeCost ? [tr(vocab.avgCost)] : []),
    tr(vocab.retailPrice),
    tr(vocab.wholesalePrice),
    ...(canSeeCost ? [tr(vocab.stockValue)] : []),
    tr(m.csvVatable),
    tr(m.csvActive),
  ];
  const csvRow = (sku: Sku) => [
    sku.code,
    sku.barcode,
    sku.name_ar,
    sku.name_en,
    tr(skuCategoryLabels[sku.category]),
    sku.bin,
    tr(unitLabels[sku.baseUnit]),
    sku.units.map((unit) => `${tr(unitLabels[unit.unit])} = ${csvQty(unit.factor)}`).join('; '),
    csvQty(sku.stockQty),
    csvQty(sku.minStock),
    csvQty(sku.reorderQty),
    tr(stockStatusLabels[stockStatus(sku)]),
    ...(canSeeCost ? [csvAmount(sku.avgCost)] : []),
    csvAmount(sku.retailPrice),
    csvAmount(sku.wholesalePrice),
    ...(canSeeCost ? [csvAmount(skuStockValue(sku))] : []),
    tr(sku.vatable ? common.yes : common.no),
    tr(sku.active ? common.yes : common.no),
  ];

  const addButton = canManageCatalog ? (
    <Button variant="primary" icon={Plus} onClick={() => setForm({ mode: 'add' })} data-testid="add-sku">
      {tr(m.addSku)}
    </Button>
  ) : null;

  return (
    <>
      <PageHeader
        title={tr(vocab.catalog)}
        subtitle={`${tr(m.catalogSubtitle)} ${tr(m.scanHint)}`}
        actions={
          canManageCatalog || canAdjustStock ? (
            <>
              {canAdjustStock ? (
                <Button icon={ArrowLeftRight} onClick={() => setAdjust({})} data-testid="adjust-stock">
                  {tr(m.adjustStock)}
                </Button>
              ) : null}
              {addButton}
            </>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-4">
        <section aria-label={tr(m.kpiRow)} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(m.tileActive)}
            value={figures.active}
            icon={Boxes}
            hint={tr(m.tileInStock, { n: num(figures.inStock) })}
            footer={inactiveCount > 0 ? tr(m.tileInactive, { n: num(inactiveCount) }) : undefined}
          />
          <StatTile
            label={tr(m.tileBelowMin)}
            value={figures.low}
            icon={TriangleAlert}
            tone={figures.low > 0 ? 'warn' : 'good'}
            onClick={() => setParams({ low: lowOnly ? '' : '1' })}
            hint={tr(lowOnly ? m.tileBelowMinActive : m.tileBelowMinHint)}
          />
          <StatTile label={tr(m.tileOut)} value={figures.out} icon={PackageX} tone={figures.out > 0 ? 'bad' : 'good'} hint={tr(m.tileOutHint)} />
          {canSeeCost ? (
            <StatTile label={tr(vocab.stockValue)} value={<Money value={figures.value} />} icon={Warehouse} hint={tr(m.tileValueHint)} />
          ) : null}
        </section>

        <div role="group" aria-label={tr(m.filterCategory)} className="flex flex-wrap items-center gap-2" data-testid="category-chips">
          <CategoryChip label={tr(m.allCategories)} count={inScope.length} selected={category === null} onSelect={() => setParams({ category: '' })} testId="chip-all" />
          {SKU_CATEGORIES.map((value) => (
            <CategoryChip
              key={value}
              label={tr(skuCategoryLabels[value])}
              count={countByCategory.get(value) ?? 0}
              selected={category === value}
              onSelect={() => setParams({ category: category === value ? '' : value })}
              testId={`chip-${value}`}
            />
          ))}
        </div>

        <p className="-mb-2 text-[13px] text-ink-2">{tr(canSeeCost ? m.amountsNoteCost : m.amountsNote)}</p>
        <DataTable
          caption={tr(m.catalogCaption)}
          columns={columns}
          rows={rows}
          rowKey={(sku) => sku.id}
          onRowClick={open}
          initialSort={{ key: 'code', dir: 'asc' }}
          pageSize={20}
          rowClassName={(sku) => (sku.active ? undefined : 'bg-sunken/40')}
          toolbar={
            <>
              <form role="search" onSubmit={submitScan} className="w-full sm:w-80">
                <SearchInput
                  value={query}
                  onChange={setQuery}
                  placeholder={tr(m.searchPlaceholder)}
                  aria-label={tr(m.searchPlaceholder)}
                  autoFocus={finePointer}
                  id="catalog-search"
                />
              </form>
              <Switch checked={lowOnly} onChange={(value) => setParams({ low: value ? '1' : '' })} label={tr(m.lowOnly)} />
              {inactiveCount > 0 || showInactive ? (
                <Switch checked={showInactive} onChange={(value) => setParams({ inactive: value ? '1' : '' })} label={tr(m.showInactive)} />
              ) : null}
            </>
          }
          csv={{ filename: 'catalog-stock', headers: csvHeaders, row: csvRow }}
          empty={
            skus.length === 0 ? (
              <EmptyState icon={ScanBarcode} title={tr(m.catalogEmpty)} description={tr(m.catalogEmptyBody)} action={addButton ?? undefined} />
            ) : (
              <EmptyState
                icon={ScanBarcode}
                title={tr(m.catalogNoMatch)}
                description={tr(m.catalogNoMatchBody)}
                action={
                  filtered ? (
                    <Button size="sm" onClick={clearFilters}>
                      {tr(m.clearFilters)}
                    </Button>
                  ) : undefined
                }
              />
            )
          }
        />
      </div>

      {form ? (
        <SkuFormModal
          open
          onClose={() => setForm(null)}
          sku={form.mode === 'edit' ? form.sku : undefined}
          defaultCategory={category ?? undefined}
          canSeeCost={canSeeCost}
          onSaved={(saved) => {
            // A new SKU must be in view straight away: drop only the filters that would hide it.
            if (form.mode !== 'add') return;
            if (!matchesSearch(skuSearchText(saved), query)) setQuery('');
            setParams({
              ...(category && saved.category !== category ? { category: '' } : {}),
              ...(lowOnly && saved.stockQty >= saved.minStock ? { low: '' } : {}),
            });
          }}
        />
      ) : null}
      {adjust ? <StockAdjustModal open onClose={() => setAdjust(null)} skuId={adjust.skuId} canSeeCost={canSeeCost} /> : null}
    </>
  );
}

function CategoryChip({ label, count, selected, onSelect, testId }: { label: string; count: number; selected: boolean; onSelect: () => void; testId: string }) {
  const { num } = useI18n();
  return (
    <Button size="sm" variant={selected ? 'primary' : 'secondary'} aria-pressed={selected} onClick={onSelect} data-testid={testId}>
      <span className="inline-flex items-baseline gap-1.5">
        {label}
        <span className={selected ? 'num opacity-90' : 'num text-ink-2'}>{num(count)}</span>
      </span>
    </Button>
  );
}
