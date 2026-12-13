/**
 * Recipe costing (bill of materials): every dish and portion size with its net price, recipe cost, food-cost
 * percentage and margin, flagged above the 35% target; the recipe editor; and the menu-engineering summary.
 *
 * Deep links: `?item=<menu item id>` opens that dish's recipe (`&size=<size id>` on a size);
 * `?view=engineering` opens the menu-engineering summary.
 */
import { useMemo, useState } from 'react';
import { ChefHat, CookingPot, FilterX, Percent, SearchX, TriangleAlert } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { formatAmount, ratioPct } from '@/core/money';
import { useVat } from '@/core/settings';
import { Badge, Button, Checkbox, cn, DataTable, EmptyState, Money, PageHeader, Panel, Select, StatTile, Tabs, type Column } from '@/core/ui';
import {
  FOOD_COST_TARGET_PCT,
  RESTAURANT_ROLES,
  foodCostPct,
  itemCosting,
  lastDays,
  useRestaurant,
  type ItemCostingRow,
} from '@/sectors/restaurant/data';
import { MenuEngineering } from './components/MenuEngineering';
import { RecipeEditor } from './components/RecipeEditor';
import { rateText } from './lib';
import { m } from './messages';

type View = 'costing' | 'engineering';

export default function RecipesPage() {
  const { tr, L, lang, num, pct } = useI18n();
  useDocumentTitle(tr(m.recipesTitle));
  const vat = useVat();
  const data = useRestaurant();
  // The chef keeps the dish recipes; add-on recipes live on the modifier groups, which are the manager's.
  const canEdit = useHasRole(RESTAURANT_ROLES.recipes);
  const canEditAddons = useHasRole(RESTAURANT_ROLES.menu);
  const canExport = useHasRole(RESTAURANT_ROLES.reports);
  const [params, patchQuery] = useQueryParams();
  const [category, setCategory] = useState('all');
  const [overOnly, setOverOnly] = useState(false);

  const view: View = params.get('view') === 'engineering' ? 'engineering' : 'costing';
  const itemId = params.get('item');
  const sizeId = params.get('size');

  /** Set address parameters; `null` removes one. Starts from the live address, so quick successive changes all land. */
  const patchParams = (patch: Record<string, string | null>) =>
    patchQuery(Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? ''])));

  const categories = useMemo(() => [...data.categories].sort((a, b) => a.sortOrder - b.sortOrder), [data.categories]);
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const rows = useMemo(() => itemCosting(data, vat), [data, vat]);
  const actualPct = useMemo(() => foodCostPct(data, lastDays(30)), [data]);

  const costed = rows.filter((row) => row.hasRecipe);
  const over = rows.filter((row) => row.overTarget);
  const menuAverage = costed.length > 0 ? costed.reduce((sum, row) => sum + row.foodCostPct, 0) / costed.length : 0;
  const visible = rows.filter((row) => (category === 'all' || row.categoryId === category) && (!overOnly || row.overTarget));
  const filtersActive = category !== 'all' || overOnly;
  const clearFilters = () => {
    setCategory('all');
    setOverOnly(false);
  };

  const sizeName = (row: ItemCostingRow) => (row.sizeId ? L({ name_ar: row.sizeName_ar ?? '', name_en: row.sizeName_en ?? '' }) : '');

  const columns: Column<ItemCostingRow>[] = [
    {
      key: 'dish',
      header: tr(m.colDish),
      cell: (row) => (
        <div className="flex min-w-40 flex-col">
          <span className="font-medium">{L(row)}</span>
          <span className="text-[13px] text-ink-2">
            {[sizeName(row), category === 'all' ? L(categoryById.get(row.categoryId) ?? null) : ''].filter(Boolean).join(lang === 'ar' ? '، ' : ', ')}
          </span>
        </div>
      ),
      sortValue: (row) => `${L(row)} ${sizeName(row)}`,
    },
    {
      key: 'price',
      header: tr(m.colPriceNet),
      align: 'end',
      cell: (row) => <Money value={row.priceNet} plain />,
      sortValue: (row) => row.priceNet,
      hideBelow: 'sm',
    },
    {
      key: 'cost',
      header: tr(m.colRecipeCost),
      align: 'end',
      cell: (row) => (row.hasRecipe ? <Money value={row.cost} plain /> : <span className="text-ink-3">—</span>),
      sortValue: (row) => (row.hasRecipe ? row.cost : null),
      hideBelow: 'sm',
    },
    {
      key: 'foodCost',
      header: tr(m.colFoodCost),
      align: 'end',
      cell: (row) =>
        row.hasRecipe ? (
          <>
            <span className={cn('flex items-center gap-1 font-medium ltr:justify-end rtl:justify-start', row.overTarget && 'text-bad')}>
              {/* Below the status column's breakpoint the flag travels with the figure: icon + text, never colour alone. */}
              {row.overTarget ? (
                <span className="inline-flex md:hidden">
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{tr(m.aboveTarget)}</span>
                </span>
              ) : null}
              <span className="num">{pct(row.foodCostPct, 1)}</span>
            </span>
            {/* On a phone the recipe cost column is folded in here. */}
            <span className="block text-[13px] text-ink-2 sm:hidden">
              <Money value={row.cost} plain />
            </span>
          </>
        ) : (
          <span className="text-ink-3">—</span>
        ),
      sortValue: (row) => (row.hasRecipe ? row.foodCostPct : null),
    },
    {
      key: 'flag',
      header: tr(m.colStatus),
      cell: (row) =>
        !row.hasRecipe ? (
          <Badge tone="info" icon={CookingPot}>
            {tr(m.noRecipe)}
          </Badge>
        ) : row.overTarget ? (
          <Badge tone="bad" icon={TriangleAlert}>
            {tr(m.aboveTarget)}
          </Badge>
        ) : (
          <Badge tone="good">{tr(m.withinTarget)}</Badge>
        ),
      sortValue: (row) => (!row.hasRecipe ? 2 : row.overTarget ? 0 : 1),
      hideBelow: 'md',
    },
    {
      key: 'margin',
      header: tr(m.colMargin),
      align: 'end',
      cell: (row) => (
        <>
          <span className="block">
            <Money value={row.margin} plain />
          </span>
          <span className="block text-[13px] text-ink-2">
            <span className="num">{pct(ratioPct(row.margin, row.priceNet), 1)}</span>
          </span>
        </>
      ),
      sortValue: (row) => row.margin,
      // The margin is also in the recipe editor; beside the sidebar at 1024 px the table has no room for it.
      hideBelowWidth: 768,
    },
  ];

  return (
    <>
      <PageHeader title={tr(m.recipesTitle)} subtitle={tr(m.recipesSubtitle, { target: rateText(FOOD_COST_TARGET_PCT) })} />

      <section className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="recipes-tiles">
        <StatTile
          label={tr(m.tileCosted)}
          value={num(costed.length)}
          icon={ChefHat}
          hint={
            rows.length - costed.length > 0 ? tr(m.tileMissing, { n: rows.length - costed.length }) : tr(m.tileCostedHint, { total: rows.length })
          }
        />
        <StatTile
          label={tr(m.tileOverTarget, { target: rateText(FOOD_COST_TARGET_PCT) })}
          value={num(over.length)}
          tone={over.length > 0 ? 'bad' : 'good'}
          icon={over.length > 0 ? TriangleAlert : undefined}
          hint={over.length > 0 ? tr(m.tileOverTargetHint) : tr(m.tileOverTargetNone)}
          onClick={
            over.length > 0
              ? () => {
                  setOverOnly(true);
                  if (view !== 'costing') patchParams({ view: null });
                }
              : undefined
          }
        />
        <StatTile label={tr(m.tileMenuAverage)} value={pct(menuAverage, 1)} icon={Percent} hint={tr(m.tileMenuAverageHint)} />
        <StatTile
          label={tr(m.tileActual)}
          value={pct(actualPct, 1)}
          tone={actualPct > FOOD_COST_TARGET_PCT ? 'bad' : 'good'}
          hint={tr(m.tileActualHint)}
        />
      </section>

      <Tabs<View>
        label={tr(m.viewLabel)}
        value={view}
        onChange={(next) => patchParams({ view: next === 'costing' ? null : next })}
        panelId="recipes-view"
        className="mb-4"
        tabs={[
          { id: 'costing', label: tr(m.viewCosting), testId: 'recipes-tab-costing' },
          { id: 'engineering', label: tr(m.viewEngineering), testId: 'recipes-tab-engineering' },
        ]}
      />

      <div id="recipes-view" role="tabpanel">
        {view === 'engineering' ? (
          <MenuEngineering onOpenItem={(id) => patchParams({ item: id, size: null })} />
        ) : (
          <Panel padding="none">
            <DataTable
              bare
              caption={tr(m.costingCaption)}
              columns={columns}
              rows={visible}
              rowKey={(row) => `${row.itemId}:${row.sizeId ?? ''}`}
              onRowClick={(row) => patchParams({ item: row.itemId, size: row.sizeId })}
              initialSort={{ key: 'foodCost', dir: 'desc' }}
              pageSize={20}
              search={{
                placeholder: tr(m.searchDishes),
                text: (row) => `${row.name_ar} ${row.name_en} ${row.sizeName_ar ?? ''} ${row.sizeName_en ?? ''}`,
              }}
              toolbar={
                <>
                  <Select
                    aria-label={tr(m.categoryFilter)}
                    className="w-full sm:w-52"
                    value={category}
                    onChange={setCategory}
                    options={[{ value: 'all', label: tr(m.allCategories) }, ...categories.map((c) => ({ value: c.id, label: L(c) }))]}
                    name="recipes-category"
                  />
                  <Checkbox checked={overOnly} onChange={setOverOnly} label={tr(m.overTargetOnly)} className="items-center py-1.5" />
                  {filtersActive ? (
                    <Button variant="ghost" icon={FilterX} onClick={clearFilters} data-testid="recipes-clear">
                      {tr(m.clearFilters)}
                    </Button>
                  ) : null}
                </>
              }
              empty={
                rows.length === 0 ? (
                  <EmptyState icon={CookingPot} title={tr(m.noDishesTitle)} description={tr(m.noDishesBody)} />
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
                canExport
                  ? {
                      filename: 'recipe-costing.csv',
                      headers: [
                        tr(m.colDish),
                        tr(m.csvSize),
                        tr(m.colCategory),
                        tr(m.csvMenuPrice),
                        tr(m.colPriceNet),
                        tr(m.colRecipeCost),
                        tr(m.colFoodCost),
                        tr(m.colMargin),
                        tr(m.csvMarginPct),
                      ],
                      row: (row) => [
                        L(row),
                        sizeName(row),
                        L(categoryById.get(row.categoryId) ?? null),
                        formatAmount(row.price, { grouping: false }),
                        formatAmount(row.priceNet, { grouping: false }),
                        row.hasRecipe ? formatAmount(row.cost, { grouping: false }) : '',
                        row.hasRecipe ? row.foodCostPct.toFixed(1) : '',
                        formatAmount(row.margin, { grouping: false }),
                        ratioPct(row.margin, row.priceNet).toFixed(1),
                      ],
                    }
                  : undefined
              }
            />
          </Panel>
        )}
      </div>

      <RecipeEditor
        itemId={itemId}
        sizeId={sizeId}
        canEdit={canEdit}
        canEditAddons={canEditAddons}
        onClose={() => patchParams({ item: null, size: null })}
        onSizeChange={(next) => patchParams({ size: next })}
      />
    </>
  );
}
