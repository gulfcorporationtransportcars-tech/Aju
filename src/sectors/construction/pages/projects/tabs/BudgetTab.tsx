/**
 * Project file — budget vs actual: per BOQ item the budget, the actual job cost by type, the variance, the
 * cost-used % against progress % (two bars) and the data layer's alert; totals; "alerts only" filter.
 */
import { useMemo, useState } from 'react';
import { CircleCheck, ListChecks } from 'lucide-react';
import { formatAmount } from '@/core/money';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Button, DataTable, EmptyState, Money, Panel, SearchInput, StatTile, Switch, matchesSearch, type Column } from '@/core/ui';
import { formatNumber } from '@/core/date';
import {
  boqBudgetVsActual,
  budgetAlertLabels,
  budgetAlerts,
  costTypeLabels,
  useConstruction,
  vocab,
  type BoqBudgetRow,
  type BoqBudgetVsActual,
  type Project,
} from '@/sectors/construction/data';
import { BudgetAlertBadge, CostProgressBars } from '../components/bits';
import { useUrlState } from '../hooks';
import { COST_TYPES, formatPct, ltr } from '../lib';
import { m } from '../messages';

type TableRow = { kind: 'item'; key: string; row: BoqBudgetRow } | { kind: 'unallocated'; key: string; actual: BoqBudgetVsActual['unallocated'] };

const ALERT_RANK = { over_budget: 0, ahead_of_progress: 1, none: 2 } as const;

export function BudgetTab({ project }: { project: Project }) {
  const { tr, L, lang } = useI18n();
  const data = useConstruction();
  const [params, setParams] = useUrlState();
  const [query, setQuery] = useState('');
  const alertsOnly = params.get('alerts') === '1';

  const bva = useMemo(() => boqBudgetVsActual(data, project.id), [data, project.id]);
  // The project as a whole can be flagged too (total cost over budget, or running ahead of overall progress).
  const projectAlert = useMemo(
    () => budgetAlerts(data).find((alert) => alert.level === 'project' && alert.project.id === project.id)?.kind ?? null,
    [data, project.id],
  );
  const alertRows = bva.rows.filter((row) => row.alert);
  const overCount = alertRows.filter((row) => row.alert === 'over_budget').length;
  const aheadCount = alertRows.length - overCount;
  const showOther = bva.totals.actual.other !== 0;

  const rows = useMemo<TableRow[]>(() => {
    const items = bva.rows
      .filter((row) => !alertsOnly || row.alert)
      .filter(({ item }) => matchesSearch(`${item.code} ${item.description_ar} ${item.description_en} ${item.section_ar} ${item.section_en}`, query))
      .map((row) => ({ kind: 'item' as const, key: row.item.id, row }));
    const general = !alertsOnly && query.trim() === '' && bva.unallocated.total !== 0;
    return general ? [...items, { kind: 'unallocated' as const, key: 'unallocated', actual: bva.unallocated }] : items;
  }, [bva, alertsOnly, query]);

  // Totals of what is listed: the whole project when nothing is filtered (general site costs included).
  const totals = useMemo(() => {
    const sum = { budget: 0, material: 0, labor: 0, equipment: 0, subcontract: 0, other: 0, actual: 0 };
    for (const entry of rows) {
      const actual = entry.kind === 'item' ? entry.row.actual : entry.actual;
      if (entry.kind === 'item') sum.budget += entry.row.budgetTotal;
      for (const type of COST_TYPES) sum[type] += actual[type];
      sum.actual += actual.total;
    }
    return sum;
  }, [rows]);

  const columns = useMemo<Column<TableRow>[]>(() => {
    const amount = (value: number) => <Money value={value} plain />;
    const actualOf = (entry: TableRow) => (entry.kind === 'item' ? entry.row.actual : entry.actual);
    // The per-type breakdown gives way first when the table is narrow (sidebar open, 1280–1440 px), so the
    // actual total, the variance and the cost-used vs progress column with its alert always stay in view. The
    // breakdown stays in the CSV export and the job cost ledger tab.
    const narrowFirst: Record<(typeof COST_TYPES)[number], 768 | 896 | 1024 | 1152 | 1280> = {
      other: 1280,
      equipment: 1152,
      subcontract: 1024,
      labor: 896,
      material: 768,
    };
    const typeColumns: Column<TableRow>[] = COST_TYPES.filter((type) => type !== 'other' || showOther).map((type) => ({
      key: type,
      header: tr(costTypeLabels[type]),
      align: 'end' as const,
      cell: (entry: TableRow) => amount(actualOf(entry)[type]),
      sortValue: (entry: TableRow) => actualOf(entry)[type],
      footer: amount(totals[type]),
      hideBelow: 'md' as const,
      hideBelowWidth: narrowFirst[type],
    }));
    return [
      {
        key: 'item',
        header: tr(vocab.boqItem),
        cell: (entry) =>
          entry.kind === 'item' ? (
            <span className="flex max-w-60 min-w-44 flex-col">
              <span>
                <span className="num font-medium">{entry.row.item.code}</span>{' '}
                <span className="ms-1">{L(entry.row.item, 'description')}</span>
              </span>
              <span className="text-xs text-ink-2">{L(entry.row.item, 'section')}</span>
            </span>
          ) : (
            <span className="flex max-w-60 min-w-44 flex-col">
              <span className="font-medium">{tr(m.unallocatedTitle)}</span>
              <span className="text-xs text-ink-2">{tr(m.unallocatedBody)}</span>
            </span>
          ),
        sortValue: (entry) => (entry.kind === 'item' ? entry.row.item.sort : null),
        footer: tr(common.total),
      },
      {
        key: 'budget',
        header: tr(vocab.budget),
        align: 'end',
        cell: (entry) => (entry.kind === 'item' ? amount(entry.row.budgetTotal) : '—'),
        sortValue: (entry) => (entry.kind === 'item' ? entry.row.budgetTotal : null),
        footer: amount(totals.budget),
      },
      ...typeColumns,
      {
        key: 'actual',
        header: tr(m.actualTotal),
        align: 'end',
        cell: (entry) => <span className="font-medium">{amount(actualOf(entry).total)}</span>,
        sortValue: (entry) => actualOf(entry).total,
        footer: amount(totals.actual),
      },
      {
        key: 'variance',
        header: tr(vocab.variance),
        align: 'end',
        cell: (entry) => (entry.kind === 'item' ? amount(entry.row.variance) : '—'),
        sortValue: (entry) => (entry.kind === 'item' ? entry.row.variance : null),
        footer: amount(totals.budget - totals.actual),
      },
      {
        key: 'bars',
        header: tr(m.usedVsProgress),
        cell: (entry) =>
          entry.kind === 'item' ? (
            <span className="flex min-w-40 flex-col items-start gap-1.5">
              <CostProgressBars className="w-full" usedPct={entry.row.usedPct} progressPct={entry.row.progressPct} alert={entry.row.alert} hasBudget={entry.row.budgetTotal > 0} />
              {entry.row.alert ? <BudgetAlertBadge kind={entry.row.alert} size="sm" /> : null}
            </span>
          ) : null,
        // Alerts first (over budget, then ahead of progress), then by how far cost runs ahead.
        sortValue: (entry) => (entry.kind === 'item' ? ALERT_RANK[entry.row.alert ?? 'none'] * 1000 - entry.row.aheadPts : null),
      },
    ];
  }, [tr, L, totals, showOther]);

  if (bva.rows.length === 0 && bva.unallocated.total === 0) {
    return (
      <Panel title={tr(m.tabBudget)} subtitle={tr(m.budgetSubtitle)}>
        <EmptyState
          icon={ListChecks}
          title={tr(m.noBoqTitle)}
          description={tr(m.noBoqBodyReadOnly)}
          action={
            <Button size="sm" onClick={() => setParams({ tab: 'boq', alerts: null })}>
              {tr(m.tabBoq)}
            </Button>
          }
        />
      </Panel>
    );
  }

  const variance = bva.totals.variance;
  const ahead = bva.totals.usedPct - bva.totals.progressPct;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={tr(m.budgetTotal)} value={<Money value={bva.totals.budget.total} />} />
        <StatTile
          label={tr(m.actualToDate)}
          value={<Money value={bva.totals.actual.total} />}
          hint={bva.totals.budget.total > 0 ? tr(m.costUsedOf, { pct: formatPct(bva.totals.usedPct) }) : undefined}
        />
        <StatTile
          label={tr(vocab.variance)}
          value={<Money value={variance} />}
          tone={variance < 0 ? 'bad' : 'good'}
          hint={tr(m.varianceHint)}
        />
        <StatTile
          label={tr(m.alertItems)}
          value={alertRows.length}
          tone={alertRows.length === 0 ? 'good' : overCount > 0 ? 'bad' : 'warn'}
          hint={alertRows.length === 0 ? tr(m.noAlertsBody) : tr(m.alertItemsHint, { over: overCount, ahead: aheadCount })}
          onClick={alertRows.length > 0 ? () => setParams({ alerts: alertsOnly ? null : '1' }) : undefined}
        />
      </div>

      <Panel>
        <div className="grid gap-x-8 gap-y-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <CostProgressBars usedPct={bva.totals.usedPct} progressPct={bva.totals.progressPct} alert={projectAlert} hasBudget={bva.totals.budget.total > 0} />
          <p className="max-w-sm text-[13px] text-ink-2">
            {ahead > 0 ? tr(m.aheadBy, { pts: ltr(formatNumber(ahead, { maxDecimals: 1 })) }) : tr(m.inStep)}
          </p>
        </div>
      </Panel>

      <Panel title={tr(m.tabBudget)} subtitle={tr(m.budgetSubtitle)} padding="none">
        <DataTable
          bare
          dense
          caption={tr(m.tabBudget)}
          columns={columns}
          rows={rows}
          rowKey={(entry) => entry.key}
          pageSize={0}
          rowClassName={(entry) => (entry.kind === 'unallocated' ? 'bg-canvas' : undefined)}
          onRowClick={(entry) => (entry.kind === 'item' ? setParams({ tab: 'costs', item: entry.row.item.id, alerts: null }, { push: true }) : setParams({ tab: 'costs', item: 'general', alerts: null }, { push: true }))}
          toolbar={
            <>
              <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchBoq)} aria-label={tr(m.searchBoq)} className="w-full sm:w-72" />
              <Switch checked={alertsOnly} onChange={(checked) => setParams({ alerts: checked ? '1' : null })} label={tr(m.alertsOnly)} />
            </>
          }
          empty={
            alertsOnly && alertRows.length === 0 ? (
              <EmptyState
                icon={CircleCheck}
                title={tr(m.noAlertsTitle)}
                description={tr(m.noAlertsBody)}
                action={
                  <Button size="sm" onClick={() => setParams({ alerts: null })}>
                    {tr(m.showAllItems)}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title={tr(common.noResults)}
                action={
                  <Button
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setParams({ alerts: null });
                    }}
                  >
                    {tr(m.showAllItems)}
                  </Button>
                }
              />
            )
          }
          csv={{
            filename: `${tr(m.budgetCsv)}-${project.code}-${lang}.csv`,
            headers: [
              tr(m.itemCode),
              tr(m.itemDescription),
              tr(vocab.budget),
              ...COST_TYPES.map((type) => `${tr(vocab.actualCost)}: ${tr(costTypeLabels[type])}`),
              tr(m.actualTotal),
              tr(vocab.variance),
              `${tr(m.costUsed)} %`,
              `${tr(vocab.progress)} %`,
              tr(common.status),
            ],
            row: (entry) => {
              const actual = entry.kind === 'item' ? entry.row.actual : entry.actual;
              const figure = (value: number) => formatAmount(value, { grouping: false });
              return entry.kind === 'item'
                ? [
                    entry.row.item.code,
                    L(entry.row.item, 'description'),
                    figure(entry.row.budgetTotal),
                    ...COST_TYPES.map((type) => figure(actual[type])),
                    figure(actual.total),
                    figure(entry.row.variance),
                    Number(entry.row.usedPct.toFixed(1)),
                    entry.row.progressPct,
                    entry.row.alert ? tr(budgetAlertLabels[entry.row.alert]) : tr(m.withinBudget),
                  ]
                : ['', tr(m.unallocatedTitle), '', ...COST_TYPES.map((type) => figure(actual[type])), figure(actual.total), '', '', '', ''];
            },
          }}
        />
      </Panel>
    </div>
  );
}
