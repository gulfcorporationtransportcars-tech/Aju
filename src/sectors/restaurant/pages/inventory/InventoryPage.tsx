/**
 * Kitchen inventory: every ingredient of the branch with what is on the shelf (in kilograms, litres or pieces),
 * its minimum, status, average cost, value and nearest expiry; the expiry alerts with what to do about each
 * lot; the ingredient detail; and, for the manager, adding and editing ingredients and stock counts.
 *
 * Deep links: `?ingredient=<id>` opens that ingredient; `?filter=low|expiring|count` presets a filter.
 */
import { useMemo, useState } from 'react';
import { CalendarClock, CalendarX, ClipboardList, FilterX, Package, PackageMinus, Plus, SearchX, Wallet } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { daysUntil } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { formatAmount } from '@/core/money';
import { Alert, Badge, Button, Checkbox, DataTable, EmptyState, ExpiryBadge, Money, PageHeader, Panel, Select, StatTile, type Column } from '@/core/ui';
import {
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  INGREDIENT_UNIT_LABELS,
  RESTAURANT_ROLES,
  STOCK_STATUS_LABELS,
  expiredBatches,
  expiringBatches,
  inventoryRows,
  useRestaurant,
  type IngredientCategory,
  type InventoryRow,
} from '@/sectors/restaurant/data';
import { CountNeededBadge, countText, Qty, StockBadge, UnitCost } from './components/common';
import { ExpiryAlerts } from './components/ExpiryAlerts';
import { IngredientDrawer } from './components/IngredientDrawer';
import { IngredientFormModal } from './components/IngredientFormModal';
import { StockCountModal } from './components/StockCountModal';
import { EXPIRY_ALERT_DAYS, qtyText, unitRate } from './lib';
import { COUNTS, m } from './messages';

const STATUS_ORDER = { out: 0, low: 1, ok: 2 } as const;
const KITCHEN_LEADS = ['restaurant_manager', 'chef'] as const;

export default function InventoryPage() {
  const { tr, L, lang, num, money } = useI18n();
  useDocumentTitle(tr(m.inventoryTitle));
  const { path } = useWorkspace();
  const data = useRestaurant();
  const canManage = useHasRole(RESTAURANT_ROLES.inventory);
  const canWaste = useHasRole(RESTAURANT_ROLES.wastage);
  const canOpenKitchenLead = useHasRole(KITCHEN_LEADS);
  const [params, patchQuery] = useQueryParams();

  const preset = params.get('filter');
  const [category, setCategory] = useState<IngredientCategory | 'all'>('all');
  const [lowOnly, setLowOnly] = useState(preset === 'low');
  const [expiringOnly, setExpiringOnly] = useState(preset === 'expiring');
  const [countOnly, setCountOnly] = useState(preset === 'count');
  const [showRetired, setShowRetired] = useState(false);
  const [form, setForm] = useState<{ ingredient: InventoryRow | null } | null>(null);
  const [countingId, setCountingId] = useState<string | null>(null);

  const ingredientId = params.get('ingredient');
  /** Set address parameters; `null` removes one. Starts from the live address, so quick successive changes all land. */
  const patchParams = (patch: Record<string, string | null>) =>
    patchQuery(Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? ''])));

  const rows = useMemo(() => inventoryRows(data), [data]);
  const expiring = useMemo(() => expiringBatches(data, EXPIRY_ALERT_DAYS), [data]);
  const expired = useMemo(() => expiredBatches(data), [data]);

  const active = rows.filter((row) => row.active);
  const lowRows = active.filter((row) => row.status !== 'ok');
  const outCount = lowRows.filter((row) => row.status === 'out').length;
  const shortRows = active.filter((row) => row.shortQty > 0);
  const totalValue = active.reduce((sum, row) => sum + row.value, 0);
  const expiringValue = expiring.reduce((sum, alert) => sum + alert.value, 0);
  const expiredValue = expired.reduce((sum, alert) => sum + alert.value, 0);

  const isExpiring = (row: InventoryRow) => row.expiredQty > 0 || (!!row.nextExpiry && daysUntil(row.nextExpiry) <= EXPIRY_ALERT_DAYS);
  const visible = rows.filter(
    (row) =>
      (showRetired || row.active) &&
      (category === 'all' || row.category === category) &&
      (!lowOnly || row.status !== 'ok') &&
      (!expiringOnly || isExpiring(row)) &&
      (!countOnly || row.shortQty > 0),
  );
  const filtersActive = category !== 'all' || lowOnly || expiringOnly || countOnly || showRetired;
  const clearFilters = () => {
    setCategory('all');
    setLowOnly(false);
    setExpiringOnly(false);
    setCountOnly(false);
    setShowRetired(false);
    if (params.has('filter')) patchParams({ filter: null });
  };

  const counting = countingId ? rows.find((row) => row.id === countingId) : undefined;

  const columns: Column<InventoryRow>[] = [
    {
      key: 'name',
      header: tr(m.colName),
      cell: (row) => (
        <div className="flex min-w-36 flex-col">
          <span className="font-medium">{L(row)}</span>
          <span className="text-[13px] text-ink-2">{L(row, 'pack')}</span>
        </div>
      ),
      sortValue: (row) => L(row),
    },
    {
      key: 'category',
      header: tr(m.colCategory),
      cell: (row) => <span className="text-ink-2">{tr(INGREDIENT_CATEGORY_LABELS[row.category])}</span>,
      sortValue: (row) => INGREDIENT_CATEGORIES.indexOf(row.category),
      // By the table's own width, so the register fits beside the sidebar at 1024 px.
      hideBelowWidth: 896,
    },
    {
      key: 'onHand',
      header: tr(m.onHand),
      align: 'end',
      cell: (row) => <Qty value={row.stockQty} unit={row.unit} strong />,
      // Quantities of different units do not compare; the share of the minimum does.
      sortValue: (row) => (row.minQty > 0 ? row.stockQty / row.minQty : row.stockQty > 0 ? Number.MAX_SAFE_INTEGER : 0),
    },
    {
      key: 'minimum',
      header: tr(m.minimum),
      align: 'end',
      cell: (row) => (row.minQty > 0 ? <Qty value={row.minQty} unit={row.unit} className="text-ink-2" /> : <span className="text-ink-3">—</span>),
      hideBelow: 'md',
    },
    {
      key: 'status',
      header: tr(m.colStatus),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StockBadge status={row.status} />
          {row.shortQty > 0 ? <CountNeededBadge /> : null}
          {!row.active ? <Badge>{tr(m.retired)}</Badge> : null}
        </span>
      ),
      sortValue: (row) => STATUS_ORDER[row.status],
    },
    {
      key: 'cost',
      header: tr(m.averageCost),
      align: 'end',
      cell: (row) => <UnitCost costMilli={row.costMilli} unit={row.unit} />,
      sortValue: (row) => unitRate(row.costMilli, row.unit).baisa,
      hideBelowWidth: 1024,
    },
    {
      key: 'value',
      header: tr(m.valueOmr),
      align: 'end',
      cell: (row) => <Money value={row.value} plain />,
      sortValue: (row) => row.value,
      footer: (shown) => <Money value={shown.reduce((sum, row) => sum + row.value, 0)} plain />,
      hideBelow: 'sm',
    },
    {
      key: 'expiry',
      header: tr(m.colNearestExpiry),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {row.expiredQty > 0 ? (
            <Badge tone="bad" icon={CalendarX}>
              {tr(m.expiredLot)}
            </Badge>
          ) : null}
          {row.nextExpiry ? (
            <ExpiryBadge date={row.nextExpiry} warnDays={EXPIRY_ALERT_DAYS} criticalDays={1} showDate />
          ) : row.expiredQty > 0 ? null : (
            <span className="text-ink-3">—</span>
          )}
        </span>
      ),
      sortValue: (row) => (row.expiredQty > 0 ? '0000-00-00' : row.nextExpiry),
    },
    {
      key: 'lots',
      header: tr(m.colLots),
      align: 'end',
      cell: (row) => num(row.batches.length),
      sortValue: (row) => row.batches.length,
      hideBelowWidth: 1152,
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(m.inventoryTitle)}
        subtitle={tr(m.inventorySubtitle)}
        actions={
          canManage ? (
            <Button variant="primary" icon={Plus} onClick={() => setForm({ ingredient: null })} data-testid="add-ingredient">
              {tr(m.addIngredient)}
            </Button>
          ) : undefined
        }
      />

      <section className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="inventory-tiles">
        <StatTile
          label={tr(m.tileStockValue)}
          value={<Money value={totalValue} />}
          icon={Wallet}
          hint={tr(m.tileStockValueHint, { ingredients: countText(active.length, COUNTS.ingredients, lang) })}
        />
        <StatTile
          label={tr(m.tileLow)}
          value={num(lowRows.length)}
          icon={PackageMinus}
          tone={lowRows.length > 0 ? 'warn' : 'good'}
          hint={lowRows.length === 0 ? tr(m.tileLowNone) : outCount > 0 ? tr(m.tileLowHint, { out: outCount }) : tr(m.tileLowHintNoneOut)}
          onClick={lowRows.length > 0 ? () => setLowOnly((value) => !value) : undefined}
        />
        <StatTile
          label={tr(m.tileExpiring, { days: EXPIRY_ALERT_DAYS })}
          value={num(expiring.length)}
          icon={CalendarClock}
          tone={expiring.length > 0 ? 'warn' : 'good'}
          hint={expiring.length > 0 ? tr(m.tileExpiringHint, { value: money(expiringValue) }) : tr(m.tileExpiringNone)}
          onClick={expiring.length > 0 ? () => setExpiringOnly((value) => !value) : undefined}
        />
        <StatTile
          label={tr(m.tileExpired)}
          value={num(expired.length)}
          icon={CalendarX}
          tone={expired.length > 0 ? 'bad' : 'good'}
          hint={expired.length > 0 ? tr(m.tileExpiredHint, { value: money(expiredValue) }) : tr(m.tileExpiredNone)}
          onClick={expired.length > 0 ? () => setExpiringOnly((value) => !value) : undefined}
        />
      </section>

      {shortRows.length > 0 ? (
        <Alert
          tone="info"
          icon={ClipboardList}
          className="mb-4"
          title={tr(m.countNeededBanner, { ingredients: countText(shortRows.length, COUNTS.ingredients, lang), n: shortRows.length })}
          action={
            <Button size="sm" onClick={() => setCountOnly(true)} data-testid="show-count-needed">
              {tr(m.showCountNeeded)}
            </Button>
          }
        >
          {tr(m.countNeededBannerBody)}
        </Alert>
      ) : null}

      <ExpiryAlerts
        expired={expired}
        expiring={expiring}
        canDiscard={canWaste}
        wastagePath={path('wastage')}
        onOpenIngredient={(id) => patchParams({ ingredient: id })}
      />

      <Panel padding="none">
        <DataTable
          bare
          caption={tr(m.inventoryCaption)}
          columns={columns}
          rows={visible}
          rowKey={(row) => row.id}
          onRowClick={(row) => patchParams({ ingredient: row.id })}
          initialSort={{ key: 'status', dir: 'asc' }}
          pageSize={25}
          search={{ placeholder: tr(m.searchIngredients), text: (row) => `${row.name_ar} ${row.name_en} ${row.pack_ar} ${row.pack_en}` }}
          toolbar={
            <>
              <Select
                aria-label={tr(m.categoryFilter)}
                className="w-full sm:w-52"
                value={category}
                onChange={(value) => setCategory(value as IngredientCategory | 'all')}
                options={[
                  { value: 'all', label: tr(m.allCategories) },
                  ...INGREDIENT_CATEGORIES.map((value) => ({ value, label: tr(INGREDIENT_CATEGORY_LABELS[value]) })),
                ]}
                name="inventory-category"
              />
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                <Checkbox checked={lowOnly} onChange={setLowOnly} label={tr(m.lowOnly)} className="items-center" />
                <Checkbox checked={expiringOnly} onChange={setExpiringOnly} label={tr(m.expiringOnly)} className="items-center" />
                {shortRows.length > 0 || countOnly ? <Checkbox checked={countOnly} onChange={setCountOnly} label={tr(m.countNeededOnly)} className="items-center" /> : null}
                {canManage ? <Checkbox checked={showRetired} onChange={setShowRetired} label={tr(m.showRetired)} className="items-center" /> : null}
              </span>
              {filtersActive ? (
                <Button variant="ghost" icon={FilterX} onClick={clearFilters} data-testid="inventory-clear">
                  {tr(m.clearFilters)}
                </Button>
              ) : null}
            </>
          }
          empty={
            rows.length === 0 ? (
              <EmptyState
                icon={Package}
                title={tr(m.noIngredientsTitle)}
                description={tr(m.noIngredientsBody)}
                action={
                  canManage ? (
                    <Button variant="primary" icon={Plus} onClick={() => setForm({ ingredient: null })}>
                      {tr(m.addIngredient)}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <EmptyState
                icon={SearchX}
                title={tr(m.noMatchTitle)}
                description={tr(m.noMatchBody)}
                action={
                  <Button size="sm" onClick={clearFilters}>
                    {tr(m.clearFilters)}
                  </Button>
                }
              />
            )
          }
          csv={
            canManage
              ? {
                  filename: 'kitchen-inventory.csv',
                  headers: [
                    tr(m.colName),
                    tr(m.colCategory),
                    tr(m.csvPack),
                    tr(m.csvUnit),
                    tr(m.csvOnHand),
                    tr(m.csvMinimum),
                    tr(m.csvShort),
                    tr(m.colStatus),
                    tr(m.csvCostRate),
                    tr(m.valueOmr),
                    tr(m.colNearestExpiry),
                    tr(m.colLots),
                  ],
                  row: (row) => [
                    L(row),
                    tr(INGREDIENT_CATEGORY_LABELS[row.category]),
                    L(row, 'pack'),
                    tr(INGREDIENT_UNIT_LABELS[row.unit]),
                    qtyText(row.stockQty).replace(/,/g, ''),
                    qtyText(row.minQty).replace(/,/g, ''),
                    qtyText(row.shortQty).replace(/,/g, ''),
                    tr(STOCK_STATUS_LABELS[row.status]),
                    unitRate(row.costMilli, row.unit).text.replace(/,/g, ''),
                    formatAmount(row.value, { grouping: false }),
                    row.nextExpiry ?? '',
                    row.batches.length,
                  ],
                }
              : undefined
          }
        />
      </Panel>

      <IngredientDrawer
        ingredientId={ingredientId}
        rows={rows}
        canManage={canManage}
        canWaste={canWaste}
        canOpenKitchenLead={canOpenKitchenLead}
        path={path}
        onClose={() => patchParams({ ingredient: null })}
        onEdit={(row) => setForm({ ingredient: row })}
        onCount={(row) => setCountingId(row.id)}
      />
      {form ? <IngredientFormModal ingredient={form.ingredient} onClose={() => setForm(null)} onAdded={(id) => patchParams({ ingredient: id })} /> : null}
      {counting ? <StockCountModal ingredient={counting} onClose={() => setCountingId(null)} /> : null}
    </>
  );
}
