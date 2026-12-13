/**
 * Executive overview — the consolidated P&L summary of the group: KPI tiles,
 * the sector comparison, the monthly trend, the expense structure and the VAT
 * position, all computed from the group ledger for the chosen period.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, CalendarCheck, CalendarClock, CalendarPlus, FileText, HandCoins, Info, Percent, Scale, TrendingUp, Wallet } from 'lucide-react';
import {
  BarChart,
  ChartCard,
  LineChart,
  Meter,
  ShareBar,
  chartTable,
  formatAxisOMR,
  type AxisAwareFormat,
  type ChartColor,
  type ChartDatum,
  type ChartSeries,
} from '@/core/charts';
import { arabicDays, daysBetween, fiscalMonths, fiscalYearRange } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import { formatAmount } from '@/core/money';
import { useVat } from '@/core/settings';
import { COMPANY } from '@/core/company';
import type { SectorId } from '@/core/types';
import {
  Alert,
  Badge,
  DataTable,
  EmptyState,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  Select,
  StatTile,
  type Column,
} from '@/core/ui';
import { Delta } from './components/Delta';
import { PeriodControls } from './components/PeriodControls';
import { WORKSPACE_CHART_COLOR } from '@/group/shared/chartColors';
import { commaJoin, ratePctInText } from '@/group/shared/format';
import { SectorChip } from '@/group/shared/SectorChip';
import { ledgerQuery, withQuery } from './lib/links';
import { apportionNote } from './lib/compare';
import { comparisonCaption, comparisonLabel, fiscalYearShort, fiscalYearState, periodLabel } from './lib/period';
import { distinctCategoryLabels, entriesInRange, expenseStructure, groupPnl, monthlyTrend, pctChange, type SectorPnl } from './lib/pnl';
import { usePeriod } from './lib/usePeriod';
import { fm } from './messages';

const isSector = (value: string): value is SectorId => SECTOR_IDS.some((id) => id === value);

/** Tighter side padding for the eight figure columns, so the comparison fits a laptop screen without scrolling. */
const NARROW = 'sm:px-2';

/** The two secondary figures under a KPI tile. */
function TileRows({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return <KeyValue columns={1} dense className="-my-1.5" items={rows} />;
}

/**
 * Bar-end labels in one style for the whole chart, chosen by its largest bar:
 * compact ("23.3K") when it reaches OMR 10,000, otherwise money with exactly
 * three decimals. The axis keeps its own compact ticks.
 */
function barLabelFormat(largest: number): AxisAwareFormat {
  const compact = formatAxisOMR.forAxis(largest);
  return Object.assign((value: number) => (Math.abs(largest) >= 10_000_000 ? compact(value) : formatAmount(value)), { forAxis: formatAxisOMR.forAxis });
}

export default function OverviewPage() {
  const { tr, lang, money, month, pct, date, num } = useI18n();
  const vat = useVat();
  useDocumentTitle(tr(fm.overviewTitle));
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const period = usePeriod({ allowCustom: false });
  const { entries, today, selection, range, compare, comparison, comparisonStatus, ledgerStart, hasComparison, query } = period;
  const [expenseSector, setExpenseSector] = useState<SectorId | ''>('');

  /* ------------------------------- the period ------------------------------ */
  const slice = useMemo(() => entriesInRange(entries, range), [entries, range]);
  const current = useMemo(() => groupPnl(slice), [slice]);
  // The previous year read like for like: a month it holds as one month-end summary is taken pro rata.
  const previous = useMemo(() => groupPnl(comparison.entries), [comparison]);
  const { group } = current;
  const before = previous.group;

  const periodText = periodLabel(selection, range, lang);
  const compareText = comparisonLabel(selection, compare, lang);
  const versus = tr(fm.versus, { period: compareText });
  const noComparison =
    comparisonStatus === 'not_started'
      ? tr(fm.notStartedComparison, { fy: fiscalYearShort(selection.fy, lang) })
      : tr(comparisonStatus === 'partial' ? fm.partialComparisonShort : fm.noComparison, { period: compareText });
  /** The change against the comparison period under a tile, in the same sign and wording as the statement. */
  const changeHint = (change: number | null, options: { unit?: 'pct' | 'pts'; goodWhen?: 'up' | 'down' } = {}) =>
    change === null ? (
      noComparison
    ) : (
      <span className="inline-flex flex-wrap items-center gap-x-1.5">
        <Delta value={change} unit={options.unit} goodWhen={options.goodWhen} />
        <span>{versus}</span>
      </span>
    );
  const pctHint = (now: number, then: number, goodWhen: 'up' | 'down' = 'up') => changeHint(hasComparison ? pctChange(now, then) : null, { goodWhen });
  // A margin on no revenue means nothing, in either period.
  const marginChange = hasComparison && group.revenue && before.revenue ? group.netMarginPct - before.netMarginPct : null;
  const comparisonNotes = hasComparison
    ? [`${tr(fm.comparedWith, { period: comparisonCaption(selection, compare, lang) })}.`, ...comparison.apportioned.map((part) => apportionNote(part)[lang])]
    : comparisonStatus === 'partial' && ledgerStart
      ? [`${tr(fm.partialComparison, { date: date(ledgerStart, 'medium'), period: compareText })}.`]
      : [];

  /* ---------------------------- fiscal-year close -------------------------- */
  const { start: fyStart, end: fyEnd } = fiscalYearRange(selection.fy);
  const fyState = fiscalYearState(selection.fy, today);
  const daysLeft = daysBetween(today, fyEnd);
  const daysText = lang === 'ar' ? arabicDays(daysLeft) : daysLeft === 1 ? '1 day' : `${num(daysLeft)} days`;

  /* ------------------------------ sector series ---------------------------- */
  // One colour per sector on every chart of the portal (the audit activity chart included).
  const sectorSeries = useMemo(
    () => SECTOR_IDS.map((id): ChartSeries & { color: ChartColor } => ({ id, label: tr(WORKSPACES[id].shortName), color: WORKSPACE_CHART_COLOR[id] })),
    [tr],
  );
  const sectorValues = (pick: (row: SectorPnl) => number) => Object.fromEntries(current.sectors.map((row) => [row.sector, pick(row)]));
  const measureData: ChartDatum[] = [
    { key: 'revenue', label: tr(fm.revenue), values: sectorValues((row) => row.pnl.revenue) },
    { key: 'expenses', label: tr(fm.expenses), values: sectorValues((row) => row.pnl.expenses) },
    { key: 'net', label: tr(fm.netProfit), values: sectorValues((row) => row.pnl.netProfit) },
  ];
  const shareSegments = current.sectors.map((row, index) => ({
    id: row.sector,
    label: tr(WORKSPACES[row.sector].shortName),
    value: Math.max(0, row.pnl.revenue),
    color: sectorSeries[index]!.color,
  }));

  /* ------------------------------ monthly trend ---------------------------- */
  const months = useMemo(() => fiscalMonths(selection.fy), [selection.fy]);
  const previousMonths = useMemo(() => fiscalMonths(selection.fy - 1), [selection.fy]);
  const trend = useMemo(() => monthlyTrend(entries, months), [entries, months]);
  const previousTrend = useMemo(() => monthlyTrend(entries, previousMonths), [entries, previousMonths]);
  const previousYearHasData = previousTrend.some((point) => point.hasData);
  const fyShort = fiscalYearShort(selection.fy, lang);
  const previousFyShort = fiscalYearShort(selection.fy - 1, lang);
  // A month with no posting is "no value", not a zero: the year in progress stops at the current month.
  const revenueByMonth: ChartDatum[] = trend.map((point) => ({
    key: point.month,
    label: month(point.month, 'narrow'),
    values: point.hasData ? { ...point.revenueBySector } : {},
  }));
  const netSeries: ChartSeries[] = [
    { id: 'current', label: fyShort, color: 'accent' },
    ...(previousYearHasData ? [{ id: 'previous', label: previousFyShort, color: 'neutral' as const }] : []),
  ];
  const netByMonth: ChartDatum[] = trend.map((point, index) => {
    const then = previousTrend[index]!;
    return {
      key: point.month,
      label: month(point.month, 'narrow'),
      values: { ...(point.hasData ? { current: point.netProfit } : {}), ...(then.hasData ? { previous: then.netProfit } : {}) },
    };
  });

  /* ----------------------------- expense structure ------------------------- */
  const expenseLines = useMemo(() => expenseStructure(slice, expenseSector || undefined), [slice, expenseSector]);
  const expenseSeries = sectorSeries.filter((series) => (expenseSector ? series.id === expenseSector : true));
  const expenseLabels = useMemo(() => distinctCategoryLabels(expenseLines.map((line) => ({ key: line.code, code: line.code, sectors: line.sectors })), lang), [expenseLines, lang]);
  const expenseLabelFormat = useMemo(() => barLabelFormat(expenseLines.reduce((largest, line) => Math.max(largest, line.total), 0)), [expenseLines]);
  const expenseData: ChartDatum[] = expenseLines.map((line) => ({
    key: line.code,
    label: expenseLabels.get(line.code) ?? line.code,
    values: Object.fromEntries(expenseSeries.filter((series) => line.bySector[series.id as SectorId] !== 0).map((series) => [series.id, line.bySector[series.id as SectorId]])),
  }));

  /* ------------------------------ sector table ----------------------------- */
  const statementPath = (sector: SectorId) => withQuery(path('pnl'), `sector=${sector}&${query}`);
  const columns: Column<SectorPnl>[] = [
    {
      key: 'sector',
      header: tr(fm.sector),
      cell: (row) => {
        const name = tr(WORKSPACES[row.sector].shortName);
        return (
          <span data-sector={row.sector} className="flex min-w-48 items-center gap-2.5">
            <SectorChip sector={row.sector} label="icon" />
            <span className="min-w-0">
              <Link
                to={statementPath(row.sector)}
                title={tr(fm.viewStatementOf, { sector: name })}
                className="block w-fit rounded-sm text-sm font-medium text-ink decoration-ink-3 underline-offset-[3px] hover:underline"
              >
                {tr(WORKSPACES[row.sector].name)}
              </Link>
              <Link
                to={WORKSPACES[row.sector].basePath}
                aria-label={tr(fm.openWorkspaceOf, { sector: name })}
                className="mt-0.5 inline-flex w-fit items-center gap-1 rounded-sm text-xs font-medium text-accent-ink underline-offset-[3px] hover:underline"
              >
                {tr(fm.openWorkspace)}
                <ArrowUpRight className="rtl-flip size-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </span>
          </span>
        );
      },
      sortValue: (row) => tr(WORKSPACES[row.sector].name),
      footer: <SectorChip sector="group" name={tr(fm.groupTotal)} />,
    },
    {
      key: 'revenue',
      header: tr(fm.revenue),
      align: 'end',
      className: NARROW,
      cell: (row) => <span data-testid={`sector-${row.sector}-revenue`}><Money value={row.pnl.revenue} plain /></span>,
      sortValue: (row) => row.pnl.revenue,
      footer: <span data-testid="group-revenue"><Money value={group.revenue} plain /></span>,
    },
    {
      key: 'directCost',
      header: tr(fm.directCosts),
      align: 'end',
      className: NARROW,
      cell: (row) => <span data-testid={`sector-${row.sector}-directCost`}><Money value={row.pnl.directCost} plain /></span>,
      sortValue: (row) => row.pnl.directCost,
      footer: <span data-testid="group-directCost"><Money value={group.directCost} plain /></span>,
    },
    {
      key: 'grossProfit',
      header: tr(fm.grossProfit),
      align: 'end',
      className: NARROW,
      cell: (row) => <span data-testid={`sector-${row.sector}-grossProfit`}><Money value={row.pnl.grossProfit} plain /></span>,
      sortValue: (row) => row.pnl.grossProfit,
      footer: <span data-testid="group-grossProfit"><Money value={group.grossProfit} plain /></span>,
    },
    {
      key: 'overhead',
      header: tr(fm.overheads),
      align: 'end',
      className: NARROW,
      cell: (row) => <span data-testid={`sector-${row.sector}-overhead`}><Money value={row.pnl.overhead} plain /></span>,
      sortValue: (row) => row.pnl.overhead,
      footer: <span data-testid="group-overhead"><Money value={group.overhead} plain /></span>,
    },
    {
      key: 'expenses',
      header: tr(fm.totalExpenses),
      align: 'end',
      className: NARROW,
      cell: (row) => <span data-testid={`sector-${row.sector}-expenses`}><Money value={row.pnl.expenses} plain /></span>,
      sortValue: (row) => row.pnl.expenses,
      footer: <span data-testid="group-expenses"><Money value={group.expenses} plain /></span>,
    },
    {
      key: 'netProfit',
      header: tr(fm.netProfit),
      align: 'end',
      className: NARROW,
      cell: (row) => <span data-testid={`sector-${row.sector}-netProfit`}><Money value={row.pnl.netProfit} plain strong /></span>,
      sortValue: (row) => row.pnl.netProfit,
      footer: <span data-testid="group-netProfit"><Money value={group.netProfit} plain /></span>,
    },
    {
      key: 'netMargin',
      header: tr(fm.netMargin),
      align: 'end',
      className: NARROW,
      cell: (row) => (row.pnl.revenue ? <span className="num">{pct(row.pnl.netMarginPct)}</span> : <span className="text-ink-3">—</span>),
      sortValue: (row) => (row.pnl.revenue ? row.pnl.netMarginPct : null),
      footer: group.revenue ? <span className="num">{pct(group.netMarginPct)}</span> : '—',
    },
    {
      key: 'share',
      header: tr(fm.shareShort),
      align: 'end',
      className: NARROW,
      cell: (row) => (row.revenueSharePct === null ? <span className="text-ink-3">—</span> : <span className="num">{pct(row.revenueSharePct)}</span>),
      sortValue: (row) => row.revenueSharePct,
      footer: group.revenue ? <span className="num">{pct(100)}</span> : '—',
    },
  ];

  const netVat = group.netVatPayable;
  // One scale for the four margin meters: the next round ten above the best margin, never under 30%.
  const marginScale = Math.max(30, Math.ceil(Math.max(group.netMarginPct, ...current.sectors.map((row) => row.pnl.netMarginPct)) / 10) * 10);
  const ledgerPath = withQuery(path('ledger'), ledgerQuery({ range }));

  return (
    <>
      <PageHeader
        title={tr(fm.overviewTitle)}
        subtitle={tr(fm.overviewSubtitle)}
        meta={
          fyState === 'open' ? (
            <>
              <Badge tone="accent" icon={CalendarClock}>
                {tr(fm.fyCloses, { date: date(fyEnd, 'long') })}
              </Badge>
              <span>{daysLeft === 0 ? tr(fm.fyClosesToday) : tr(fm.fyDaysLeft, { days: daysText })}</span>
            </>
          ) : fyState === 'upcoming' ? (
            <Badge tone="info" icon={CalendarPlus}>
              {tr(fm.fyOpens, { date: date(fyStart, 'long') })}
            </Badge>
          ) : (
            <Badge icon={CalendarCheck}>{tr(fm.fyClosed, { date: date(fyEnd, 'long') })}</Badge>
          )
        }
        actions={
          <LinkButton to={withQuery(path('pnl'), query)} variant="primary" icon={FileText}>
            {tr(fm.fullStatement)}
          </LinkButton>
        }
      />

      <PeriodControls period={period} className="mb-4" />

      <section aria-label={tr(fm.figuresFor, { period: periodText })} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label={tr(fm.revenue)}
          icon={TrendingUp}
          to={withQuery(path('ledger'), ledgerQuery({ kind: 'revenue', range }))}
          value={<span data-testid="kpi-revenue"><Money value={group.revenue} /></span>}
          hint={pctHint(group.revenue, before.revenue)}
          footer={
            <TileRows
              rows={[
                { label: tr(fm.previousPeriod), value: hasComparison ? <Money value={before.revenue} plain /> : '—' },
                { label: tr(fm.change), value: hasComparison ? <Money value={group.revenue - before.revenue} plain /> : '—' },
              ]}
            />
          }
        />
        <StatTile
          label={tr(fm.expenses)}
          icon={Wallet}
          to={withQuery(path('ledger'), ledgerQuery({ kind: 'cost', range }))}
          value={<span data-testid="kpi-expenses"><Money value={group.expenses} /></span>}
          hint={pctHint(group.expenses, before.expenses, 'down')}
          footer={
            <TileRows
              rows={[
                { label: tr(fm.directCosts), value: <Money value={group.directCost} plain /> },
                { label: tr(fm.overheads), value: <Money value={group.overhead} plain /> },
              ]}
            />
          }
        />
        {/* A loss is a negative net profit, as on the statement; the tile turns to the bad tone. */}
        <StatTile
          label={tr(fm.netProfit)}
          icon={HandCoins}
          to={withQuery(path('pnl'), query)}
          tone={group.netProfit < 0 ? 'bad' : 'accent'}
          value={<span data-testid="kpi-net-profit"><Money value={group.netProfit} /></span>}
          hint={pctHint(group.netProfit, before.netProfit)}
          footer={
            <TileRows
              rows={[
                { label: tr(fm.grossProfit), value: <Money value={group.grossProfit} plain /> },
                { label: tr(fm.previousPeriod), value: hasComparison ? <Money value={before.netProfit} plain /> : '—' },
              ]}
            />
          }
        />
        <StatTile
          label={tr(fm.netMargin)}
          icon={Percent}
          to={withQuery(path('pnl'), query)}
          value={<span data-testid="kpi-net-margin">{group.revenue ? pct(group.netMarginPct) : '—'}</span>}
          hint={!hasComparison ? noComparison : marginChange === null ? undefined : changeHint(marginChange, { unit: 'pts' })}
          footer={
            <TileRows
              rows={[
                { label: tr(fm.grossMargin), value: group.revenue ? <span className="num">{pct(group.grossMarginPct)}</span> : '—' },
                { label: tr(fm.previousPeriod), value: hasComparison && before.revenue ? <span className="num">{pct(before.netMarginPct)}</span> : '—' },
              ]}
            />
          }
        />
      </section>

      {comparisonNotes.length > 0 ? (
        <p data-testid="comparison-basis" className="mt-2 flex items-start gap-1.5 text-[13px] text-ink-2">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{comparisonNotes.join(' ')}</span>
        </p>
      ) : null}

      {current.count === 0 ? (
        <Panel className="mt-4">
          <EmptyState
            title={tr(fm.emptyLedgerTitle)}
            description={tr(fm.emptyLedgerHint)}
            action={
              <LinkButton to={path('ledger')} icon={FileText}>
                {tr(fm.ledgerTitle)}
              </LinkButton>
            }
          />
        </Panel>
      ) : (
        <>
          <Panel
            className="mt-4"
            padding="none"
            title={tr(fm.sectorComparison)}
            subtitle={`${periodText}. ${tr(fm.amountsInOmr)}. ${tr(fm.sectorComparisonHint)}`}
          >
            <DataTable
              bare
              className="[&_td]:text-[13px]"
              caption={tr(fm.sectorComparison)}
              columns={columns}
              rows={current.sectors}
              rowKey={(row) => row.sector}
              pageSize={0}
              onRowClick={(row) => navigate(statementPath(row.sector))}
            />
          </Panel>

          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <ChartCard
              title={tr(fm.bySectorChart)}
              subtitle={periodText}
              legend={sectorSeries}
              table={chartTable(measureData, sectorSeries, { categoryHeader: tr(fm.measure), format: money, total: tr(fm.groupTotal) })}
            >
              <BarChart
                data={measureData}
                series={sectorSeries}
                valueFormat={formatAxisOMR}
                tooltipFormat={money}
                ariaLabel={tr(fm.bySectorAria)}
                height={340}
              />
            </ChartCard>
            <div className="flex min-w-0 flex-col gap-4">
              <ChartCard
                title={tr(fm.revenueShareTitle)}
                subtitle={periodText}
                table={{
                  headers: [tr(fm.sector), tr(fm.revenue), tr(fm.shareShort)],
                  rows: [
                    ...current.sectors.map((row) => [
                      tr(WORKSPACES[row.sector].shortName),
                      money(row.pnl.revenue),
                      row.revenueSharePct === null ? '—' : pct(row.revenueSharePct),
                    ]),
                    [tr(fm.groupTotal), money(group.revenue), group.revenue ? pct(100) : '—'],
                  ],
                }}
                footer={
                  <KeyValue
                    columns={1}
                    dense
                    className="-my-1.5"
                    items={[{ label: tr(fm.groupTotal), value: <Money value={group.revenue} strong /> }]}
                  />
                }
              >
                {group.revenue > 0 ? (
                  <ShareBar segments={shareSegments} valueFormat={money} height={24} ariaLabel={tr(fm.revenueShareAria)} />
                ) : (
                  <p className="py-6 text-sm text-ink-2">{tr(fm.noRevenue)}</p>
                )}
              </ChartCard>
              <ChartCard
                className="flex-1"
                title={tr(fm.marginBySector)}
                subtitle={periodText}
                table={{
                  headers: [tr(fm.sector), tr(fm.netMargin)],
                  rows: [
                    ...current.sectors.map((row) => [tr(WORKSPACES[row.sector].shortName), row.pnl.revenue ? pct(row.pnl.netMarginPct) : '—']),
                    [tr(fm.groupTotal), group.revenue ? pct(group.netMarginPct) : '—'],
                  ],
                }}
              >
                <div className="space-y-3">
                  {current.sectors.map((row) => (
                    <Meter
                      key={row.sector}
                      size="sm"
                      label={tr(WORKSPACES[row.sector].shortName)}
                      value={row.pnl.revenue ? row.pnl.netMarginPct : 0}
                      max={marginScale}
                      valueLabel={row.pnl.revenue ? pct(row.pnl.netMarginPct) : '—'}
                    />
                  ))}
                  <Meter
                    size="sm"
                    label={tr(fm.groupTotal)}
                    value={group.revenue ? group.netMarginPct : 0}
                    max={marginScale}
                    valueLabel={group.revenue ? pct(group.netMarginPct) : '—'}
                  />
                </div>
              </ChartCard>
            </div>
          </div>
        </>
      )}

      <section className="mt-6" aria-labelledby="overview-trend">
        <header className="mb-3">
          <h2 id="overview-trend" className="text-base font-semibold text-ink">
            {tr(fm.monthlyTrend, { fy: fyShort })}
          </h2>
          <p className="mt-0.5 text-[13px] text-ink-2">{tr(fm.trendScope)}</p>
        </header>
        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard
            title={tr(fm.revenueByMonth)}
            legend={sectorSeries}
            table={chartTable(revenueByMonth, sectorSeries, { categoryHeader: tr(fm.month), format: money, total: tr(fm.groupTotal) })}
          >
            <BarChart
              data={revenueByMonth}
              series={sectorSeries}
              mode="stacked"
              valueFormat={formatAxisOMR}
              tooltipFormat={money}
              ariaLabel={tr(fm.revenueByMonthAria, { fy: fyShort })}
            />
          </ChartCard>
          <ChartCard
            title={tr(fm.netByMonth)}
            subtitle={previousYearHasData ? tr(fm.comparedWith, { period: previousFyShort }) : undefined}
            legend={netSeries.length > 1 ? netSeries : undefined}
            table={chartTable(netByMonth, netSeries, { categoryHeader: tr(fm.month), format: money })}
          >
            <LineChart
              data={netByMonth}
              series={netSeries}
              area={netSeries.length === 1}
              valueFormat={formatAxisOMR}
              tooltipFormat={money}
              ariaLabel={tr(fm.netByMonthAria, { fy: fyShort, previous: previousFyShort })}
            />
          </ChartCard>
        </div>
      </section>

      {current.count > 0 ? (
        <section className="mt-6" aria-labelledby="overview-expenses">
          <header className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <h2 id="overview-expenses" className="text-base font-semibold text-ink">
                {tr(fm.expenseStructure)}
              </h2>
              <p className="mt-0.5 text-[13px] text-ink-2">{commaJoin(lang, tr(fm.expenseStructureHint), periodText)}</p>
            </div>
            <Select
              className="no-print w-full sm:w-64"
              aria-label={tr(fm.expenseSectorFilter)}
              value={expenseSector}
              onChange={(value) => setExpenseSector(isSector(value) ? value : '')}
              options={[{ value: '', label: tr(fm.allSectors) }, ...SECTOR_IDS.map((id) => ({ value: id, label: tr(WORKSPACES[id].shortName) }))]}
            />
          </header>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <ChartCard
              title={tr(fm.topExpenses)}
              legend={expenseSeries.length > 1 ? expenseSeries : undefined}
              table={chartTable(expenseData, expenseSeries, {
                categoryHeader: tr(fm.expenseCategory),
                format: money,
                ...(expenseSeries.length > 1 ? { total: tr(fm.groupTotal) } : {}),
              })}
            >
              {expenseData.length > 0 ? (
                <BarChart
                  data={expenseData}
                  series={expenseSeries}
                  mode="stacked"
                  orientation="horizontal"
                  maxBars={8}
                  showValues
                  valueFormat={expenseLabelFormat}
                  tooltipFormat={money}
                  ariaLabel={tr(fm.topExpensesAria)}
                />
              ) : (
                <p className="py-6 text-sm text-ink-2">{tr(fm.noExpenses)}</p>
              )}
            </ChartCard>

            <Panel
              title={tr(fm.vatPosition)}
              subtitle={periodText}
              actions={
                <LinkButton to={withQuery(path('vat'), `fy=${selection.fy}`)} size="sm" icon={Scale}>
                  {tr(fm.vatSummaryLink)}
                </LinkButton>
              }
            >
              <KeyValue
                columns={1}
                className="-my-2.5"
                items={[
                  { label: tr(fm.outputVat), value: <Money value={group.outputVat} /> },
                  { label: tr(fm.inputVat), value: <Money value={group.inputVat} /> },
                  {
                    label: tr(netVat < 0 ? fm.netVatRefundable : fm.netVatPayable),
                    value: <Money value={Math.abs(netVat)} strong tone="none" />,
                  },
                  {
                    label: tr(fm.vatRate),
                    value: vat.vatEnabled ? (
                      <Badge tone="good">{commaJoin(lang, tr(fm.vatEnabled), ratePctInText(vat.ratePct))}</Badge>
                    ) : (
                      <Badge tone="warn">{tr(fm.vatDisabled)}</Badge>
                    ),
                  },
                  { label: tr(fm.tin), value: <span className="num">{COMPANY.tin}</span> },
                ]}
              />
            </Panel>
          </div>
        </section>
      ) : null}

      <Alert tone="neutral" className="mt-6" title={tr(fm.sourceNoteTitle)} action={
        <LinkButton to={ledgerPath} size="sm">
          {tr(fm.openLedger)}
        </LinkButton>
      }>
        <p>{tr(fm.sourceNote)}</p>
        <p className="mt-1">{tr(fm.postingsCount, { n: num(current.count) })}</p>
      </Alert>
    </>
  );
}
