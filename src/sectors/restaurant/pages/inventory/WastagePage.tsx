/**
 * Wastage & spoilage log: today's entries, the touch-friendly "Log wastage" dialog, the history of a period
 * filtered by reason and ingredient, wastage cost per day and by reason, and wastage as a share of net sales.
 *
 * Deep links: `?log=<ingredient id>` (or `?log=1`) opens the log dialog; `?ingredient=<id>` presets the
 * ingredient filter; `?entry=<WST number>` opens an entry.
 */
import { useMemo, useState } from 'react';
import { CookingPot, FilterX, Package, Percent, ReceiptText, SearchX, Trash2 } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { BarChart, ChartCard, ShareBar, chartTable, formatAxisOMR } from '@/core/charts';
import { daysBetween, todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { formatAmount, ratioPct } from '@/core/money';
import type { ISODate } from '@/core/types';
import { Button, Combobox, DataTable, DateInput, Drawer, EmptyState, KeyValue, Money, PageHeader, Panel, Select, StatTile, type Column } from '@/core/ui';
import { Link } from 'react-router-dom';
import {
  RESTAURANT_ROLES,
  WASTAGE_REASONS,
  WASTAGE_REASON_LABELS,
  refundWriteOffs,
  revenueOf,
  useRestaurant,
  type RefundWriteOff,
  type WastageEntry,
  type WastageReason,
} from '@/sectors/restaurant/data';
import { countText, Qty, qtyString, ReasonBadge, Section, staffName, wastedThing, WASTAGE_REASON_ICON } from './components/common';
import { LogWastageModal } from './components/LogWastageModal';
import { PERIOD_PRESETS, dayLabel, pctText, presetPeriod, qtyText, wastageByDay, wastageByReason, wastageRows, type PeriodPreset, type WastageRow } from './lib';
import { COUNTS, m, UNIT_LABELS } from './messages';

export default function WastagePage() {
  const { tr, L, lang, date, time, money, pct } = useI18n();
  useDocumentTitle(tr(m.wastageTitle));
  const { path } = useWorkspace();
  const data = useRestaurant();
  const canLog = useHasRole(RESTAURANT_ROLES.wastage);
  const canExport = useHasRole(RESTAURANT_ROLES.reports);
  const [params, patchQuery] = useQueryParams();
  const today = todayISO();

  const [preset, setPreset] = useState<PeriodPreset>('14');
  const [from, setFrom] = useState<ISODate | ''>('');
  const [to, setTo] = useState<ISODate | ''>('');
  const [reason, setReason] = useState<WastageReason | 'all'>('all');
  // A link from the inventory screen presets the ingredient; an id the catalogue does not hold is ignored.
  const [ingredientId, setIngredientId] = useState<string | null>(() => {
    const linked = params.get('ingredient');
    return linked && data.ingredients.some((ingredient) => ingredient.id === linked) ? linked : null;
  });

  const logParam = params.get('log');
  const entryParam = params.get('entry');
  /** Set address parameters; `null` removes one. Starts from the live address, so quick successive changes all land. */
  const patchParams = (patch: Record<string, string | null>) =>
    patchQuery(Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? ''])));

  const period = useMemo(() => presetPeriod(preset, today, { from, to }), [preset, today, from, to]);
  const rows = useMemo(() => wastageRows(data, { period, reason, ingredientId }), [data, period, reason, ingredientId]);
  const todayRows = useMemo(() => wastageRows(data, { period: { from: today, to: today }, reason: 'all', ingredientId: null }), [data, today]);
  // Food made for refunded receipts and not restocked is written off too (the ledger's wastage line). It has no
  // reason or ingredient, so the reason and ingredient filters leave it out.
  const refundsApply = reason === 'all' && ingredientId === null;
  const periodRefunds = useMemo(() => refundWriteOffs(data, period), [data, period]);
  const refunds = useMemo<RefundWriteOff[]>(() => (refundsApply ? periodRefunds : []), [refundsApply, periodRefunds]);
  const todayRefunds = useMemo(() => refundWriteOffs(data, { from: today, to: today }), [data, today]);
  const byDay = useMemo(() => {
    const days = wastageByDay(rows, period);
    for (const refund of refunds) {
      const day = days.find((candidate) => candidate.date === toOmanDate(refund.at));
      if (day) day.cost += refund.cost;
    }
    return days;
  }, [rows, period, refunds]);
  const byReason = useMemo(() => wastageByReason(rows), [rows]);
  const sales = useMemo(() => revenueOf(data, period), [data, period]);
  const ingredients = useMemo(() => [...data.ingredients].sort((a, b) => L(a).localeCompare(L(b), lang)), [data.ingredients, L, lang]);

  const refundCost = refunds.reduce((sum, refund) => sum + refund.cost, 0);
  const total = rows.reduce((sum, row) => sum + row.cost, 0) + refundCost;
  const todayTotal = todayRows.reduce((sum, row) => sum + row.cost, 0) + todayRefunds.reduce((sum, refund) => sum + refund.cost, 0);
  /** "3 entries" or "3 entries and 1 refunded receipt". */
  const entriesText = (entries: number, refundCount: number) => {
    if (refundCount === 0) return countText(entries, COUNTS.entries, lang);
    if (entries === 0) return countText(refundCount, COUNTS.refunds, lang);
    return tr(m.withRefunds, { entries: countText(entries, COUNTS.entries, lang), refunds: countText(refundCount, COUNTS.refunds, lang) });
  };
  const days = daysBetween(period.from, period.to) + 1;
  const topReason = byReason[0];
  const filtersActive = preset !== '14' || reason !== 'all' || ingredientId !== null;
  const clearFilters = () => {
    setPreset('14');
    setFrom('');
    setTo('');
    setReason('all');
    setIngredientId(null);
    if (params.has('ingredient')) patchParams({ ingredient: null });
  };

  const selected = entryParam ? data.wastage.find((entry) => entry.number === entryParam) : undefined;

  const what = (entry: WastageEntry) => {
    const thing = wastedThing(data, entry);
    const name = lang === 'ar' ? thing.name_ar : thing.name_en;
    const sizeName = lang === 'ar' ? thing.size_ar : thing.size_en;
    return { thing, name: sizeName ? `${name} (${sizeName})` : name };
  };
  const qtyCell = (entry: WastageEntry) => {
    const { thing } = what(entry);
    return thing.kind === 'dish' ? <span className="whitespace-nowrap">{countText(entry.qty, COUNTS.portions, lang)}</span> : <Qty value={entry.qty} unit={thing.unit ?? 'pcs'} />;
  };

  const periodLabel = (value: PeriodPreset): string =>
    value === '7' ? tr(m.last7) : value === '14' ? tr(m.last14) : value === '30' ? tr(m.last30) : value === 'month' ? tr(m.thisMonth) : tr(m.customRange);

  const daySeries = [{ id: 'cost', label: tr(m.seriesCost) }];
  const dayData = byDay.map((day) => ({ key: day.date, label: dayLabel(day.date), values: { cost: day.cost } }));

  const columns: Column<WastageRow>[] = [
    { key: 'number', header: tr(m.colNumber), cell: (row) => <span className="num font-medium">{row.entry.number}</span>, sortValue: (row) => row.entry.number, hideBelowWidth: 896 },
    {
      key: 'when',
      header: tr(m.colWhen),
      cell: (row) => (
        <div className="flex flex-col items-start">
          <span className="num">{date(row.entry.at, 'short')}</span>
          <span className="num text-[13px] text-ink-2">{time(row.entry.at)}</span>
          {/* The number column folds in here when the table is narrow. */}
          <span className="num text-[13px] text-ink-2 @4xl:hidden">{row.entry.number}</span>
        </div>
      ),
      sortValue: (row) => row.entry.at,
    },
    {
      key: 'what',
      header: tr(m.colWhat),
      cell: (row) => {
        const { thing, name } = what(row.entry);
        const Icon = thing.kind === 'dish' ? CookingPot : Package;
        return (
          <div className="flex min-w-40 flex-col">
            <span className="font-medium">{name}</span>
            <span className="inline-flex flex-wrap items-center gap-x-1 text-[13px] text-ink-2">
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              {tr(thing.kind === 'dish' ? m.preparedDish : m.rawIngredient)}
              <span className="ms-1 sm:hidden">{qtyCell(row.entry)}</span>
            </span>
          </div>
        );
      },
      sortValue: (row) => what(row.entry).name,
    },
    { key: 'qty', header: tr(m.quantity), align: 'end', cell: (row) => qtyCell(row.entry), hideBelow: 'sm' },
    { key: 'reason', header: tr(m.colReason), cell: (row) => <ReasonBadge reason={row.entry.reason} />, sortValue: (row) => WASTAGE_REASONS.indexOf(row.entry.reason) },
    {
      key: 'note',
      header: tr(m.colNote),
      cell: (row) =>
        row.entry.note ? (
          <span className="line-clamp-2 max-w-56 text-ink-2">
            <bdi>{row.entry.note}</bdi>
          </span>
        ) : (
          <span className="text-ink-3">—</span>
        ),
      hideBelowWidth: 1024,
    },
    // The name is in the entry's detail; the column only fits when the table itself is wide.
    { key: 'by', header: tr(m.colLoggedBy), cell: (row) => staffName(row.entry.by, lang), sortValue: (row) => staffName(row.entry.by, lang), hideBelowWidth: 1024 },
    {
      key: 'cost',
      header: tr(m.costOmr),
      align: 'end',
      cell: (row) => (
        <>
          <span className="block">
            <Money value={row.cost} plain className="font-medium" />
          </span>
          {row.cost !== row.entry.cost ? <span className="block text-[13px] text-ink-2">{tr(m.partOfEntry, { cost: formatAmount(row.entry.cost) })}</span> : null}
        </>
      ),
      sortValue: (row) => row.cost,
      footer: (shown) => <Money value={shown.reduce((sum, row) => sum + row.cost, 0)} plain />,
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(m.wastageTitle)}
        subtitle={tr(m.wastageSubtitle)}
        actions={
          canLog ? (
            <Button variant="primary" size="lg" icon={Trash2} onClick={() => patchParams({ log: '1' })} data-testid="log-wastage">
              {tr(m.logWastage)}
            </Button>
          ) : undefined
        }
      />

      <section className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="wastage-tiles">
        <StatTile label={tr(m.tileToday)} value={<Money value={todayTotal} />} icon={Trash2} hint={entriesText(todayRows.length, todayRefunds.length)} />
        <StatTile
          label={tr(m.tilePeriod)}
          value={<Money value={total} />}
          hint={tr(m.tilePeriodHint, { entries: entriesText(rows.length, refunds.length), avg: money(Math.round(total / Math.max(1, days))) })}
        />
        <StatTile
          label={tr(m.tilePct)}
          value={sales.net > 0 ? pct(ratioPct(total, sales.net), 2) : '—'}
          icon={Percent}
          hint={sales.net > 0 ? tr(m.tilePctHint, { sales: money(sales.net) }) : tr(m.tilePctNoSales)}
        />
        <StatTile
          label={tr(m.tileTopReason)}
          value={topReason ? tr(WASTAGE_REASON_LABELS[topReason.reason]) : '—'}
          icon={topReason ? WASTAGE_REASON_ICON[topReason.reason] : undefined}
          hint={topReason ? tr(m.tileTopReasonHint, { cost: money(topReason.cost), pct: pctText(ratioPct(topReason.cost, total), 0) }) : tr(m.tileTopReasonNone)}
        />
      </section>

      <Panel
        className="mb-4"
        padding="none"
        title={tr(m.todayHeading)}
        subtitle={
          todayRows.length + todayRefunds.length > 0 ? tr(m.todaySummary, { entries: entriesText(todayRows.length, todayRefunds.length), cost: money(todayTotal) }) : undefined
        }
      >
        {todayRows.length + todayRefunds.length === 0 ? (
          <EmptyState
            icon={Trash2}
            title={tr(m.todayEmptyTitle)}
            description={tr(m.todayEmptyBody)}
            className="py-8"
            action={
              canLog ? (
                <Button icon={Trash2} onClick={() => patchParams({ log: '1' })}>
                  {tr(m.logWastage)}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-line" data-testid="wastage-today">
            {todayRows.map((row) => {
              const { name } = what(row.entry);
              return (
                <li key={row.entry.id}>
                  <button
                    type="button"
                    onClick={() => patchParams({ entry: row.entry.number })}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-start transition-colors hover:bg-sunken/50 focus-visible:-outline-offset-2"
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-2 text-sm">
                        <span className="font-medium text-ink">{name}</span>
                        <span className="text-ink-2">{qtyCell(row.entry)}</span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
                        <ReasonBadge reason={row.entry.reason} size="sm" />
                        <span className="num">{time(row.entry.at)}</span>
                        <span>{staffName(row.entry.by, lang)}</span>
                      </span>
                    </span>
                    <Money value={row.cost} strong />
                  </button>
                </li>
              );
            })}
            {todayRefunds.map((refund) => (
              <RefundItem key={refund.orderId} refund={refund} />
            ))}
          </ul>
        )}
      </Panel>

      <div className="mb-4 flex flex-wrap items-end gap-2" role="group" aria-label={tr(m.filtersLabel)}>
        <Select
          aria-label={tr(m.period)}
          className="w-full sm:w-44"
          value={preset}
          onChange={(value) => setPreset(value as PeriodPreset)}
          options={PERIOD_PRESETS.map((value) => ({ value, label: periodLabel(value) }))}
          name="wastage-period"
        />
        {preset === 'custom' ? (
          <>
            <DateInput aria-label={tr(m.fromDate)} className="w-[calc(50%-0.25rem)] sm:w-40" value={from || period.from} max={to || today} onChange={setFrom} name="wastage-from" />
            <DateInput aria-label={tr(m.toDate)} className="w-[calc(50%-0.25rem)] sm:w-40" value={to || period.to} min={from || undefined} max={today} onChange={setTo} name="wastage-to" />
          </>
        ) : null}
        <Select
          aria-label={tr(m.reasonFilter)}
          className="w-[calc(50%-0.25rem)] sm:w-48"
          value={reason}
          onChange={(value) => setReason(value as WastageReason | 'all')}
          options={[{ value: 'all', label: tr(m.allReasons) }, ...WASTAGE_REASONS.map((value) => ({ value, label: tr(WASTAGE_REASON_LABELS[value]) }))]}
          name="wastage-reason"
        />
        <Combobox
          aria-label={tr(m.ingredientFilter)}
          className="w-[calc(50%-0.25rem)] sm:w-60"
          options={ingredients.map((ingredient) => ({ value: ingredient.id, label: L(ingredient) }))}
          value={ingredientId}
          onChange={setIngredientId}
          placeholder={tr(m.allIngredients)}
          clearable
        />
        {filtersActive ? (
          <Button variant="ghost" icon={FilterX} onClick={clearFilters} data-testid="wastage-clear">
            {tr(m.clearFilters)}
          </Button>
        ) : null}
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title={tr(m.chartDaily)}
          subtitle={tr(m.dateRange, { from: date(period.from), to: date(period.to) })}
          table={chartTable(
            byDay.map((day) => ({ key: day.date, label: date(day.date), values: { cost: day.cost } })),
            daySeries,
            { categoryHeader: tr(m.dayHeader), format: money },
          )}
        >
          <BarChart
            data={dayData}
            series={daySeries}
            height={240}
            valueFormat={formatAxisOMR}
            tooltipFormat={money}
            ariaLabel={tr(m.chartDailyAria, { from: date(period.from), to: date(period.to) })}
            legend={false}
          />
        </ChartCard>
        <ChartCard
          title={tr(m.chartReason)}
          subtitle={tr(m.tilePeriod)}
          table={{
            headers: [tr(m.reasonHeader), tr(m.entriesHeader), tr(m.cost), tr(m.shareHeader)],
            rows: [
              ...byReason.map((row) => [tr(WASTAGE_REASON_LABELS[row.reason]), row.count, money(row.cost), pct(ratioPct(row.cost, total), 0)]),
              ...(refunds.length > 0 ? [[tr(m.refundedFood), refunds.length, money(refundCost), pct(ratioPct(refundCost, total), 0)]] : []),
            ],
          }}
        >
          {byReason.length === 0 && refunds.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-2">{tr(m.chartReasonEmpty)}</p>
          ) : (
            <ShareBar
              segments={[
                ...byReason.map((row) => ({ id: row.reason, label: tr(WASTAGE_REASON_LABELS[row.reason]), value: row.cost })),
                ...(refundCost > 0 ? [{ id: 'refunds', label: tr(m.refundedFood), value: refundCost }] : []),
              ]}
              valueFormat={money}
              height={12}
              ariaLabel={tr(m.chartReasonAria)}
            />
          )}
        </ChartCard>
      </div>

      <Panel padding="none" title={tr(m.historyHeading)}>
        <DataTable
          bare
          caption={tr(m.historyCaption)}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.entry.id}
          onRowClick={(row) => patchParams({ entry: row.entry.number })}
          initialSort={{ key: 'when', dir: 'desc' }}
          pageSize={15}
          search={{
            placeholder: tr(m.searchWastage),
            text: (row) => {
              const thing = wastedThing(data, row.entry);
              return `${row.entry.number} ${thing.name_ar} ${thing.name_en} ${row.entry.note ?? ''} ${WASTAGE_REASON_LABELS[row.entry.reason].ar} ${WASTAGE_REASON_LABELS[row.entry.reason].en}`;
            },
          }}
          empty={
            filtersActive ? (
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
            ) : (
              <EmptyState icon={Trash2} title={tr(m.historyEmptyTitle)} description={tr(m.historyEmptyBody)} />
            )
          }
          csv={
            canExport
              ? {
                  filename: `wastage-${period.from}-${period.to}.csv`,
                  headers: [tr(m.colNumber), tr(m.csvDate), tr(m.csvTime), tr(m.csvKind), tr(m.colWhat), tr(m.csvQty), tr(m.csvUnit2), tr(m.colReason), tr(m.colNote), tr(m.colLoggedBy), tr(m.costOmr)],
                  row: (row) => {
                    const { thing, name } = what(row.entry);
                    return [
                      row.entry.number,
                      row.date,
                      time(row.entry.at),
                      tr(thing.kind === 'dish' ? m.preparedDish : m.rawIngredient),
                      name,
                      qtyText(row.entry.qty).replace(/,/g, ''),
                      thing.kind === 'dish' ? tr(m.csvPortions) : tr(UNIT_LABELS[thing.unit ?? 'pcs']),
                      tr(WASTAGE_REASON_LABELS[row.entry.reason]),
                      row.entry.note ?? '',
                      staffName(row.entry.by, lang),
                      formatAmount(row.cost, { grouping: false }),
                    ];
                  },
                }
              : undefined
          }
        />
      </Panel>

      {periodRefunds.length > 0 ? (
        <Panel className="mt-4" padding="none" title={tr(m.refundsHeading)} subtitle={tr(m.refundsSubtitle)}>
          {refundsApply ? (
            <ul className="divide-y divide-line" data-testid="wastage-refunds">
              {periodRefunds.map((refund) => (
                <RefundItem key={refund.orderId} refund={refund} withDate />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm text-ink-2">{tr(m.refundsFiltered)}</p>
          )}
        </Panel>
      ) : null}

      <Drawer
        open={!!entryParam}
        onClose={() => patchParams({ entry: null })}
        title={selected ? tr(m.entryTitle, { number: selected.number }) : tr(m.entryNotFound)}
        description={selected ? what(selected).name : undefined}
      >
        {selected ? (
          <div className="flex flex-col gap-5">
            <KeyValue
              columns={2}
              items={[
                { label: tr(m.quantity), value: qtyCell(selected) },
                { label: tr(m.cost), value: <Money value={selected.cost} strong /> },
                { label: tr(m.colReason), value: <ReasonBadge reason={selected.reason} /> },
                { label: tr(m.entryLoggedAt), value: <span className="tabular">{`${date(selected.at)} ${time(selected.at)}`}</span> },
                { label: tr(m.colLoggedBy), value: staffName(selected.by, lang) },
                ...(selected.note ? [{ label: tr(m.colNote), value: <span dir="auto">{selected.note}</span> }] : []),
              ]}
            />
            <Section title={tr(m.entryComponents)}>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {selected.components.map((component) => {
                  const ingredient = data.ingredients.find((i) => i.id === component.ingredientId);
                  return (
                    <li key={component.ingredientId} className="grid grid-cols-[minmax(0,1fr)_auto_5.5rem] items-baseline gap-3 px-3 py-2 text-sm">
                      <Link to={`${path('inventory')}?ingredient=${encodeURIComponent(component.ingredientId)}`} className="min-w-0 truncate font-medium text-accent-ink underline-offset-2 hover:underline">
                        {ingredient ? L(ingredient) : component.ingredientId}
                      </Link>
                      <span className="text-ink-2">{ingredient ? <Qty value={component.qty} unit={ingredient.unit} /> : qtyString(component.qty, 'pcs', lang)}</span>
                      <span className="tabular ltr:text-end rtl:text-start">
                        <Money value={component.cost} plain />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Section>
          </div>
        ) : (
          <EmptyState icon={SearchX} title={tr(m.entryNotFound)} description={tr(m.entryNotFoundBody)} />
        )}
      </Drawer>

      {logParam && canLog ? <LogWastageModal initialIngredientId={logParam === '1' ? null : logParam} onClose={() => patchParams({ log: null })} /> : null}
    </>
  );
}

/** A refunded receipt whose food was written off: in the wastage figures, but not an entry of the register. */
function RefundItem({ refund, withDate = false }: { refund: RefundWriteOff; withDate?: boolean }) {
  const { tr, date, time } = useI18n();
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3" data-testid="wastage-refund">
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-sm font-medium text-ink">
          <ReceiptText className="size-4 shrink-0 text-ink-2" aria-hidden="true" />
          <span>{tr(m.refundRow)}</span>
          <span className="num">{refund.receiptNo ?? refund.orderNumber}</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-2">
          {withDate ? <span className="num">{date(refund.at, 'short')}</span> : null}
          <span className="num">{time(refund.at)}</span>
        </span>
      </span>
      <Money value={refund.cost} strong />
    </li>
  );
}
