/**
 * Menu-engineering summary: every dish classed by popularity (share of portions sold) and profitability
 * (margin a portion) over a sales period, with the four classes summarised above the table.
 */
import { useMemo, useState } from 'react';
import { Dog, Puzzle, Star, Tractor, type LucideIcon } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { formatAmount, ratioPct } from '@/core/money';
import { useVat } from '@/core/settings';
import { Badge, cn, DataTable, EmptyState, Money, Panel, SegmentedControl, Select, TONE_SOFT, type Column, type Tone } from '@/core/ui';
import {
  MENU_CLASS_HINTS,
  MENU_CLASS_LABELS,
  RESTAURANT_ROLES,
  lastDays,
  menuEngineering,
  monthToDate,
  useRestaurant,
  type MenuClass,
  type MenuEngineeringRow,
} from '@/sectors/restaurant/data';
import { COUNTS, m } from '../messages';
import { countText } from './common';

const CLASSES: readonly MenuClass[] = ['star', 'plowhorse', 'puzzle', 'dog'];
const CLASS_LOOK: Record<MenuClass, { tone: Tone; icon: LucideIcon }> = {
  star: { tone: 'good', icon: Star },
  plowhorse: { tone: 'info', icon: Tractor },
  puzzle: { tone: 'warn', icon: Puzzle },
  dog: { tone: 'neutral', icon: Dog },
};

type EngineeringPeriod = '7' | '30' | 'month';

export function MenuEngineering({ onOpenItem }: { onOpenItem: (itemId: string) => void }) {
  const { tr, L, lang, num, pct, money } = useI18n();
  const vat = useVat();
  const data = useRestaurant();
  const canExport = useHasRole(RESTAURANT_ROLES.reports);
  const [preset, setPreset] = useState<EngineeringPeriod>('30');
  const [classFilter, setClassFilter] = useState<MenuClass | 'all'>('all');

  const period = useMemo(() => (preset === 'month' ? monthToDate() : lastDays(Number(preset))), [preset]);
  const result = useMemo(() => menuEngineering(data, period, undefined, vat), [data, period, vat]);
  const categories = useMemo(() => new Map(data.categories.map((category) => [category.id, category])), [data.categories]);

  const summary = useMemo(() => {
    const totalMargin = result.rows.reduce((sum, row) => sum + Math.max(0, row.totalMargin), 0);
    return CLASSES.map((cls) => {
      const rows = result.rows.filter((row) => row.class === cls);
      const margin = rows.reduce((sum, row) => sum + Math.max(0, row.totalMargin), 0);
      return { cls, count: rows.length, sharePct: totalMargin > 0 ? ratioPct(margin, totalMargin) : 0 };
    });
  }, [result]);

  const sold = result.rows.reduce((sum, row) => sum + row.qty, 0);
  const visible = classFilter === 'all' ? result.rows : result.rows.filter((row) => row.class === classFilter);
  const totals = visible.reduce((sum, row) => ({ qty: sum.qty + row.qty, margin: sum.margin + row.totalMargin, net: sum.net + row.net }), { qty: 0, margin: 0, net: 0 });

  const columns: Column<MenuEngineeringRow>[] = [
    {
      key: 'dish',
      header: tr(m.colDish),
      cell: (row) => (
        <div className="flex min-w-40 flex-col">
          <span className="font-medium">{L(row)}</span>
          <span className="text-[13px] text-ink-2 md:hidden">{L(categories.get(row.categoryId) ?? null)}</span>
        </div>
      ),
      sortValue: (row) => L(row),
    },
    {
      key: 'category',
      header: tr(m.colCategory),
      cell: (row) => <span className="text-ink-2">{L(categories.get(row.categoryId) ?? null)}</span>,
      sortValue: (row) => categories.get(row.categoryId)?.sortOrder,
      hideBelow: 'md',
    },
    {
      key: 'class',
      header: tr(m.colClass),
      cell: (row) => (
        <Badge tone={CLASS_LOOK[row.class].tone} icon={CLASS_LOOK[row.class].icon} title={tr(MENU_CLASS_HINTS[row.class])}>
          {tr(MENU_CLASS_LABELS[row.class])}
        </Badge>
      ),
      sortValue: (row) => CLASSES.indexOf(row.class),
    },
    { key: 'qty', header: tr(m.colSold), align: 'end', cell: (row) => num(row.qty), sortValue: (row) => row.qty, footer: num(totals.qty) },
    { key: 'mix', header: tr(m.colMix), align: 'end', cell: (row) => pct(row.mixPct, 1), sortValue: (row) => row.mixPct, hideBelow: 'sm' },
    { key: 'unitMargin', header: tr(m.colUnitMargin), align: 'end', cell: (row) => <Money value={row.unitMargin} plain />, sortValue: (row) => row.unitMargin },
    {
      key: 'totalMargin',
      header: tr(m.colTotalMargin),
      align: 'end',
      cell: (row) => <Money value={row.totalMargin} plain className="font-medium" />,
      sortValue: (row) => row.totalMargin,
      footer: <Money value={totals.margin} plain />,
    },
    {
      key: 'net',
      header: tr(m.colNetSales),
      align: 'end',
      cell: (row) => <Money value={row.net} plain />,
      sortValue: (row) => row.net,
      footer: <Money value={totals.net} plain />,
      hideBelow: 'lg',
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl min-w-0 flex-1 basis-72 text-sm text-ink-2">
          {tr(m.engineeringIntro, { popular: pct(result.popularityThresholdPct, 1).replace('%', ''), margin: money(result.averageMargin) })}
        </p>
        <SegmentedControl<EngineeringPeriod>
          label={tr(m.engineeringPeriod)}
          value={preset}
          onChange={setPreset}
          options={[
            { value: '7', label: tr(m.last7) },
            { value: '30', label: tr(m.last30) },
            { value: 'month', label: tr(m.thisMonth) },
          ]}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {summary.map(({ cls, count, sharePct }) => {
          const look = CLASS_LOOK[cls];
          const Icon = look.icon;
          const selected = classFilter === cls;
          return (
            <button
              key={cls}
              type="button"
              aria-pressed={selected}
              onClick={() => setClassFilter(selected ? 'all' : cls)}
              data-testid={`class-${cls}`}
              className={cn(
                'flex min-w-0 flex-col rounded-lg border bg-surface p-3 text-start transition-[color,background-color,border-color] hover:bg-raised sm:p-4',
                selected ? 'border-accent' : 'border-line hover:border-line-strong',
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">{tr(MENU_CLASS_LABELS[cls])}</span>
                <span className={cn('grid size-7 shrink-0 place-items-center rounded-md', TONE_SOFT[look.tone])}>
                  <Icon className="size-4" aria-hidden="true" />
                </span>
              </span>
              <span className="mt-1 text-lg font-semibold text-ink">{countText(count, COUNTS.dishes, lang)}</span>
              <span className="text-[13px] text-ink-2">{tr(m.classMarginShare, { pct: num(sharePct, 0) })}</span>
              <span className="mt-2 hidden text-[13px] text-ink-2 sm:block">{tr(MENU_CLASS_HINTS[cls])}</span>
            </button>
          );
        })}
      </div>

      <Panel padding="none">
        <DataTable
          bare
          caption={tr(m.engineeringCaption)}
          columns={columns}
          rows={visible}
          rowKey={(row) => row.itemId}
          onRowClick={(row) => onOpenItem(row.itemId)}
          initialSort={{ key: 'totalMargin', dir: 'desc' }}
          pageSize={20}
          search={{ placeholder: tr(m.searchDishes), text: (row) => `${row.name_ar} ${row.name_en}` }}
          toolbar={
            <Select
              aria-label={tr(m.classFilter)}
              className="w-full sm:w-48"
              value={classFilter}
              onChange={(value) => setClassFilter(value as MenuClass | 'all')}
              options={[{ value: 'all', label: tr(m.allClasses) }, ...CLASSES.map((cls) => ({ value: cls, label: tr(MENU_CLASS_LABELS[cls]) }))]}
              name="engineering-class"
            />
          }
          empty={sold === 0 ? <EmptyState title={tr(m.noSalesTitle)} description={tr(m.noSalesBody)} /> : <EmptyState title={tr(m.noMatchTitle)} description={tr(m.noMatchBody)} />}
          csv={
            canExport
              ? {
                  filename: `menu-engineering-${period.from}-${period.to}.csv`,
                  headers: [tr(m.colDish), tr(m.colCategory), tr(m.colClass), tr(m.colSold), tr(m.colMix), tr(m.colUnitMargin), tr(m.colTotalMargin), tr(m.colNetSales)],
                  row: (row) => [
                    L(row),
                    L(categories.get(row.categoryId) ?? null),
                    tr(MENU_CLASS_LABELS[row.class]),
                    row.qty,
                    row.mixPct.toFixed(1),
                    formatAmount(row.unitMargin, { grouping: false }),
                    formatAmount(row.totalMargin, { grouping: false }),
                    formatAmount(row.net, { grouping: false }),
                  ],
                }
              : undefined
          }
        />
      </Panel>
    </div>
  );
}
