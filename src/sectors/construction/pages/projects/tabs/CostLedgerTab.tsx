/**
 * Project file — job cost ledger: every actual cost posting of the project (date, cost type, BOQ item, source
 * document, amount) with filters and totals, plus where the cost came from and how it built up by month.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Handshake, Package, Plus, Receipt, ScrollText, Tractor, Users, type LucideIcon } from 'lucide-react';
import { BarChart, ChartCard, ShareBar, chartTable, formatAxisOMR, type ChartDatum, type ChartSeries } from '@/core/charts';
import { formatAmount } from '@/core/money';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import {
  Badge,
  Button,
  Combobox,
  DataTable,
  EmptyState,
  Money,
  Panel,
  SearchInput,
  Select,
  matchesSearch,
  type Column,
} from '@/core/ui';
import {
  costSourceLabels,
  costTypeLabels,
  projectCostBreakdown,
  projectCostLedger,
  useConstruction,
  vocab,
  type BoqItem,
  type CostSource,
  type CostType,
  type Project,
  type ProjectCost,
} from '@/sectors/construction/data';
import { ExpenseFormModal } from '../components/ExpenseFormModal';
import { usePermissions, useUrlState, useUserName } from '../hooks';
import { COST_TYPES, costSourcePath } from '../lib';
import { m } from '../messages';

const COST_ICON: Record<CostType, LucideIcon> = { material: Package, labor: Users, equipment: Tractor, subcontract: Handshake, other: Receipt };
const SOURCES: readonly CostSource[] = ['requisition', 'site_log', 'equipment', 'subcontract', 'expense', 'opening'];
/** `?item=general` lists the costs booked to the project without a BOQ item. */
const GENERAL = 'general';

const isCostType = (value: string | null): value is CostType => value !== null && (COST_TYPES as readonly string[]).includes(value);
const isSource = (value: string | null): value is CostSource => value !== null && (SOURCES as readonly string[]).includes(value);

type LedgerRow = { cost: ProjectCost; item?: BoqItem };

export function CostLedgerTab({ project }: { project: Project }) {
  const { tr, L, lang, date, money, month } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const userName = useUserName();
  const { canManageProjects } = usePermissions();
  const [params, setParams] = useUrlState();
  const [query, setQuery] = useState('');
  const [recording, setRecording] = useState(false);

  const type = isCostType(params.get('type')) ? (params.get('type') as CostType) : '';
  const source = isSource(params.get('source')) ? (params.get('source') as CostSource) : '';
  const itemParam = params.get('item') ?? '';
  const items = useMemo(() => data.boqItems.filter((item) => item.projectId === project.id).sort((a, b) => a.sort - b.sort), [data.boqItems, project.id]);
  const itemFilter = itemParam === GENERAL || items.some((item) => item.id === itemParam) ? itemParam : '';

  const breakdown = useMemo(() => projectCostBreakdown(data, project.id), [data, project.id]);
  const allRows = useMemo(() => projectCostLedger(data, project.id), [data, project.id]);
  const rows = useMemo<LedgerRow[]>(
    () =>
      projectCostLedger(data, project.id, {
        ...(type ? { type } : {}),
        ...(source ? { source } : {}),
        ...(itemFilter && itemFilter !== GENERAL ? { boqItemId: itemFilter } : {}),
      })
        .filter(({ cost }) => itemFilter !== GENERAL || !cost.boqItemId)
        .filter(({ cost, item }) =>
          matchesSearch(`${cost.ref} ${cost.externalRef ?? ''} ${cost.description_ar} ${cost.description_en} ${item?.code ?? ''}`, query),
        ),
    [data, project.id, type, source, itemFilter, query],
  );
  const total = useMemo(() => rows.reduce((sum, row) => sum + row.cost.amount, 0), [rows]);
  const filtering = Boolean(type || source || itemFilter || query.trim());
  const clearFilters = () => {
    setQuery('');
    setParams({ type: null, source: null, item: null });
  };

  const columns = useMemo<Column<LedgerRow>[]>(
    () => [
      {
        key: 'date',
        header: tr(common.date),
        cell: ({ cost }) => <span className="num whitespace-nowrap">{date(cost.date, 'short')}</span>,
        sortValue: ({ cost }) => cost.date,
      },
      {
        key: 'type',
        header: tr(m.costType),
        cell: ({ cost }) => (
          <Badge icon={COST_ICON[cost.type]} size="sm">
            {tr(costTypeLabels[cost.type])}
          </Badge>
        ),
        sortValue: ({ cost }) => COST_TYPES.indexOf(cost.type),
      },
      {
        key: 'item',
        header: tr(vocab.boqItem),
        cell: ({ item }) =>
          item ? (
            <span className="flex max-w-56 min-w-28 flex-col">
              <span className="num font-medium">{item.code}</span>
              <span className="truncate text-xs text-ink-2" title={L(item, 'description')}>
                {L(item, 'description')}
              </span>
            </span>
          ) : (
            <span className="text-ink-2">{tr(m.noBoqItem)}</span>
          ),
        sortValue: ({ item }) => item?.sort ?? null,
        hideBelow: 'md',
      },
      {
        key: 'description',
        header: tr(common.description),
        cell: ({ cost }) => <span className="block max-w-80 min-w-48">{L(cost, 'description')}</span>,
      },
      {
        key: 'source',
        header: tr(m.sourceDocument),
        cell: ({ cost }) => {
          const to = costSourcePath(cost);
          return (
            <span className="flex min-w-36 flex-col">
              {to ? (
                <Link to={path(to)} className="num w-fit font-medium text-accent-ink hover:underline">
                  {cost.ref}
                </Link>
              ) : (
                <span className="num font-medium">{cost.ref}</span>
              )}
              <span className="text-xs text-ink-2">
                {tr(costSourceLabels[cost.source])}
                {cost.externalRef ? <span className="num ms-1.5">{cost.externalRef}</span> : null}
              </span>
            </span>
          );
        },
        sortValue: ({ cost }) => cost.ref,
      },
      {
        key: 'by',
        header: tr(m.postedBy),
        cell: ({ cost }) => <span className="whitespace-nowrap text-ink-2">{userName(cost.createdBy)}</span>,
        hideBelow: 'xl',
      },
      {
        key: 'amount',
        header: tr(common.amountOmr),
        align: 'end',
        cell: ({ cost }) => <Money value={cost.amount} plain />,
        sortValue: ({ cost }) => cost.amount,
        footer: <Money value={total} plain />,
      },
    ],
    [tr, L, date, path, userName, total],
  );

  /* -------------------------------- charts -------------------------------- */
  const typeSeries: ChartSeries[] = COST_TYPES.filter((value) => breakdown.byType.some((row) => row.type === value && row.actual !== 0)).map((value) => ({
    id: value,
    label: tr(costTypeLabels[value]),
  }));
  const monthData: ChartDatum[] = breakdown.byMonth.map((row) => ({
    key: row.month,
    label: month(row.month),
    values: Object.fromEntries(typeSeries.map((series) => [series.id, row[series.id as CostType]])),
  }));
  const sourceSegments = breakdown.bySource.filter((row) => row.amount > 0).map((row) => ({ id: row.source, label: tr(costSourceLabels[row.source]), value: row.amount }));

  const canRecord = canManageProjects && (project.status === 'active' || project.status === 'completed');
  const recordButton = canRecord ? (
    <Button size="sm" variant="primary" icon={Plus} onClick={() => setRecording(true)}>
      {tr(m.recordExpense)}
    </Button>
  ) : undefined;

  return (
    <div className="flex flex-col gap-4">
      {allRows.length > 0 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard
            title={tr(m.costByMonth)}
            legend={typeSeries}
            table={chartTable(monthData, typeSeries, { categoryHeader: tr(m.monthLabel), format: money, total: tr(common.total) })}
          >
            <BarChart data={monthData} series={typeSeries} mode="stacked" valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.costByMonthAria)} height={220} />
          </ChartCard>
          <ChartCard
            title={tr(m.costBySource)}
            table={{
              headers: [tr(m.source), tr(m.postings), tr(common.amountOmr)],
              rows: breakdown.bySource.map((row) => [tr(costSourceLabels[row.source]), row.count, formatAmount(row.amount)]),
            }}
            footer={
              <span>
                {tr(vocab.actualCost)} <Money value={breakdown.actual} className="font-medium text-ink" />
              </span>
            }
          >
            <ShareBar segments={sourceSegments} valueFormat={money} ariaLabel={tr(m.costBySourceAria)} height={24} showLegend />
          </ChartCard>
        </div>
      ) : null}

      <Panel title={tr(m.tabCosts)} subtitle={tr(m.costsSubtitle)} padding="none" actions={recordButton}>
        {allRows.length === 0 ? (
          <EmptyState icon={ScrollText} title={tr(m.noCostsTitle)} description={tr(m.noCostsBody)} action={recordButton} />
        ) : (
          <DataTable
            bare
            dense
            caption={tr(m.tabCosts)}
            columns={columns}
            rows={rows}
            rowKey={({ cost }) => cost.id}
            initialSort={{ key: 'date', dir: 'desc' }}
            pageSize={25}
            toolbar={
              <>
                <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchCosts)} aria-label={tr(m.searchCosts)} className="w-full sm:w-64" />
                <Select
                  className="w-full sm:w-44"
                  aria-label={tr(m.filterType)}
                  value={type}
                  onChange={(value) => setParams({ type: value || null })}
                  options={[{ value: '', label: tr(m.allTypes) }, ...COST_TYPES.map((value) => ({ value, label: tr(costTypeLabels[value]) }))]}
                />
                <Select
                  className="w-full sm:w-48"
                  aria-label={tr(m.filterSource)}
                  value={source}
                  onChange={(value) => setParams({ source: value || null })}
                  options={[{ value: '', label: tr(m.allSources) }, ...SOURCES.map((value) => ({ value, label: tr(costSourceLabels[value]) }))]}
                />
                <Combobox
                  className="w-full sm:w-64"
                  aria-label={tr(m.filterItem)}
                  value={itemFilter || null}
                  onChange={(value) => setParams({ item: value })}
                  clearable
                  placeholder={tr(m.allBoqItems)}
                  options={[
                    ...items.map((item) => ({ value: item.id, label: L(item, 'description'), hint: item.code })),
                    { value: GENERAL, label: tr(m.unallocatedTitle) },
                  ]}
                />
              </>
            }
            empty={
              <EmptyState
                title={tr(m.noCostsMatch)}
                action={
                  filtering ? (
                    <Button size="sm" onClick={clearFilters}>
                      {tr(m.clearFilters)}
                    </Button>
                  ) : undefined
                }
              />
            }
            csv={{
              filename: `${tr(m.costsCsv)}-${project.code}-${lang}.csv`,
              headers: [
                tr(common.date),
                tr(m.costType),
                tr(vocab.boqItem),
                tr(common.description),
                tr(m.source),
                tr(common.reference),
                tr(m.supplierRef),
                tr(common.amountOmr),
                tr(m.postedBy),
              ],
              row: ({ cost, item }) => [
                cost.date,
                tr(costTypeLabels[cost.type]),
                item?.code ?? '',
                L(cost, 'description'),
                tr(costSourceLabels[cost.source]),
                cost.ref,
                cost.externalRef ?? '',
                formatAmount(cost.amount, { grouping: false }),
                userName(cost.createdBy),
              ],
            }}
          />
        )}
      </Panel>

      {recording ? <ExpenseFormModal open onClose={() => setRecording(false)} project={project} /> : null}
    </div>
  );
}
