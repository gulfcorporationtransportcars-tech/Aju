/**
 * Daily site progress and manpower attendance. One project at a time: the site diary as a month calendar or a
 * register, the report of a day in full, the form that writes or amends it (the labour cost posts to the
 * project's job cost), and the summaries of the period — headcount by trade per day, man-days, labour cost and
 * the progress trend.
 */
import { useMemo } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardPen, HardHat, List, Plus, TrendingUp, Users, Wallet } from 'lucide-react';
import { BarChart, ChartCard, LineChart, chartTable, type ChartDatum, type ChartSeries } from '@/core/charts';
import { addDays, monthKey, omanWeekday, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { formatAmount, ratioPct } from '@/core/money';
import type { ISODate } from '@/core/types';
import {
  Alert,
  Button,
  DataTable,
  EmptyState,
  Field,
  IconButton,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  SegmentedControl,
  Select,
  StatTile,
  type Column,
} from '@/core/ui';
import {
  manDaysOf,
  progressTrend,
  siteManpowerSummary,
  tradeLabels,
  useConstruction,
  vocab,
  weatherLabels,
  weightedProgress,
  type ManpowerSummary,
  type SiteLog,
} from '@/sectors/construction/data';
import { Figure, WeatherBadge } from './components/bits';
import { SiteDiaryCalendar, type DiaryEntry } from './components/SiteDiaryCalendar';
import { SiteLogDrawer } from './components/SiteLogDrawer';
import { SiteLogFormModal } from './components/SiteLogFormModal';
import { useCounted, usePermissions, useUrlState, useUserName } from './hooks';
import {
  OTHER_TRADES,
  PERIODS,
  daysInRange,
  foldTrades,
  formatPct,
  formatPoints,
  formatQty,
  isMonthKey,
  isRestDay,
  manpowerChartValues,
  missingLogDays,
  parseDiaryView,
  parsePeriod,
  pickProject,
  shiftMonth,
  sortProjects,
  type DiaryView,
  type PeriodDays,
} from './lib';
import { m } from './messages';

interface LogRow {
  log: SiteLog;
  headcount: number;
  manDays: number;
}

type TradeRow = ManpowerSummary['byTrade'][number];

/** Short weekday names indexed by `omanWeekday` (0 = Sunday). */
const WEEKDAYS = [m.sunday, m.monday, m.tuesday, m.wednesday, m.thursday, m.friday, m.saturday] as const;

/** `08/12` — the day and month of a date, the same in both languages, for chart axes. */
const dayMonth = (date: ISODate): string => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

const isDate = (value: string | null): value is ISODate => value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);

export default function SiteLogsPage() {
  const { tr, L, lang, date, time, month: monthName } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const permissions = usePermissions();
  const userName = useUserName();
  const counted = useCounted();
  const [params, setParams] = useUrlState();
  const today = todayISO();
  useDocumentTitle(tr(m.siteLogsTitle));

  /* ------------------------------- selection ------------------------------- */
  const projects = useMemo(() => {
    const logged = new Set(data.siteLogs.map((log) => log.projectId));
    return sortProjects(data.projects.filter((project) => project.status === 'active' || logged.has(project.id)));
  }, [data.projects, data.siteLogs]);
  const project = pickProject(projects, params.get('project'), permissions.employeeId);
  const period = parsePeriod(params.get('period'));
  const view = parseDiaryView(params.get('view'));
  const monthParam = params.get('month');
  const month = isMonthKey(monthParam) ? monthParam : monthKey(today);
  const from = addDays(today, -(period - 1));

  const logParam = params.get('log');
  const selected = logParam ? data.siteLogs.find((log) => log.id === logParam || log.number === logParam) : undefined;
  const newParam = params.get('new');
  const editParam = params.get('edit');
  const editing = permissions.canLog && editParam ? data.siteLogs.find((log) => log.id === editParam) : undefined;
  const creating = permissions.canLog && newParam !== null && !editing;

  const openLog = (log: SiteLog) => setParams({ log: log.id }, { push: true });
  const startNew = (day?: ISODate) => setParams({ new: day ?? '1', edit: null });

  /* --------------------------------- figures -------------------------------- */
  const projectId = project?.id ?? '';
  const rows = useMemo<LogRow[]>(
    () =>
      data.siteLogs
        .filter((log) => log.projectId === projectId)
        .map((log) => ({ log, headcount: log.manpower.reduce((sum, row) => sum + row.count, 0), manDays: manDaysOf(log.manpower) }))
        .sort((a, b) => b.log.date.localeCompare(a.log.date)),
    [data.siteLogs, projectId],
  );
  const entries = useMemo(() => new Map<ISODate, DiaryEntry>(rows.map((row) => [row.log.date, { log: row.log, headcount: row.headcount }])), [rows]);
  const summary = useMemo(() => siteManpowerSummary(data, projectId, { from, to: today }), [data, projectId, from, today]);
  const missing = useMemo(
    () => (project ? missingLogDays(project, new Set(entries.keys()), from, today, today) : []),
    [project, entries, from, today],
  );
  const progressNow = useMemo(() => weightedProgress(data, projectId), [data, projectId]);
  const trend = useMemo(() => {
    const points = progressTrend(data, projectId, today);
    const inPeriod = points.filter((point) => point.date >= from);
    // The last reading before the period opens the line, so the change within the period is visible.
    const opening = [...points].reverse().find((point) => point.date < from);
    return opening ? [opening, ...inPeriod] : inPeriod;
  }, [data, projectId, today, from]);
  const progressChange = trend.length > 1 ? progressNow - trend[0]!.progressPct : 0;

  /* --------------------------------- charts --------------------------------- */
  const { manpowerSeries, manpowerData } = useMemo(() => {
    const { shown, folded } = foldTrades(summary.byTrade);
    const series: ChartSeries[] = shown.map((trade) => ({ id: trade, label: tr(tradeLabels[trade]) }));
    if (folded.length > 0) series.push({ id: OTHER_TRADES, label: tr(m.otherTrades), color: 'neutral' });
    const byDate = new Map(summary.days.map((day) => [day.date, day]));
    const chart: ChartDatum[] = daysInRange(from, today).map((day) => {
      const logged = byDate.get(day);
      return { key: day, label: dayMonth(day), values: logged ? manpowerChartValues(logged.byTrade, shown, folded) : {} };
    });
    return { manpowerSeries: series, manpowerData: chart };
  }, [summary, from, today, tr]);

  const trendSeries = useMemo<ChartSeries[]>(() => [{ id: 'progress', label: tr(vocab.progress), color: 'accent' }], [tr]);
  const trendData = useMemo<ChartDatum[]>(
    () => trend.map((point) => ({ key: point.date, label: dayMonth(point.date), values: { progress: Math.round(point.progressPct * 10) / 10 } })),
    [trend],
  );
  const trendMin = trend.length > 0 ? Math.max(0, Math.floor((Math.min(...trend.map((point) => point.progressPct)) - 2) / 5) * 5) : 0;

  /* --------------------------------- tables --------------------------------- */
  const listTotals = useMemo(
    () => ({
      headcount: rows.reduce((sum, row) => sum + row.headcount, 0),
      manDays: Math.round(rows.reduce((sum, row) => sum + row.manDays, 0) * 100) / 100,
      cost: rows.reduce((sum, row) => sum + row.log.laborCost, 0),
    }),
    [rows],
  );

  const listColumns = useMemo<Column<LogRow>[]>(
    () => [
      {
        key: 'date',
        header: tr(m.reportDate),
        cell: ({ log }) => (
          <span className="flex flex-col">
            <span className="font-medium whitespace-nowrap text-accent-ink">
              {tr(WEEKDAYS[omanWeekday(log.date)]!)}
              {tr(m.listSeparator)}
              {date(log.date, 'medium')}
            </span>
            <span className="num self-start text-xs text-ink-2">{log.number}</span>
          </span>
        ),
        sortValue: ({ log }) => log.date,
        footer: tr(m.totalRow),
      },
      { key: 'weather', header: tr(vocab.weather), cell: ({ log }) => <WeatherBadge weather={log.weather} size="sm" />, sortValue: ({ log }) => log.weather, hideBelow: 'md' },
      {
        key: 'headcount',
        header: tr(vocab.headcount),
        align: 'end',
        cell: ({ headcount }) => <span className="num">{headcount}</span>,
        sortValue: ({ headcount }) => headcount,
        footer: <span className="num">{listTotals.headcount}</span>,
      },
      {
        key: 'manDays',
        header: tr(vocab.manDays),
        align: 'end',
        cell: ({ manDays }) => <span className="num">{formatQty(manDays)}</span>,
        sortValue: ({ manDays }) => manDays,
        footer: <span className="num">{formatQty(listTotals.manDays)}</span>,
        hideBelow: 'sm',
      },
      {
        key: 'cost',
        header: tr(m.labourCostOmr),
        align: 'end',
        cell: ({ log }) => <Money value={log.laborCost} plain />,
        sortValue: ({ log }) => log.laborCost,
        footer: <Money value={listTotals.cost} plain />,
      },
      {
        key: 'updates',
        header: tr(m.boqProgress),
        cell: ({ log }) =>
          log.progressUpdates.length > 0 ? (
            <span className="whitespace-nowrap">{counted(log.progressUpdates.length, m.itemsUpdatedOne, m.itemsUpdated)}</span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ log }) => log.progressUpdates.length,
        hideBelow: 'lg',
      },
      {
        key: 'note',
        header: tr(m.progressNote),
        cell: ({ log }) => (
          <span className="line-clamp-2 max-w-md min-w-48 text-[13px] text-ink-2" title={L(log, 'progress')}>
            {L(log, 'progress')}
          </span>
        ),
        hideBelow: 'md',
      },
    ],
    [tr, L, date, counted, listTotals],
  );

  const tradeColumns = useMemo<Column<TradeRow>[]>(
    () => [
      { key: 'trade', header: tr(m.trade), cell: (row) => tr(tradeLabels[row.trade]), sortValue: (row) => tr(tradeLabels[row.trade]), footer: tr(m.totalRow) },
      {
        key: 'attendance',
        header: tr(m.attendances),
        align: 'end',
        cell: (row) => <span className="num">{row.headcount}</span>,
        sortValue: (row) => row.headcount,
        footer: <span className="num">{summary.byTrade.reduce((sum, row) => sum + row.headcount, 0)}</span>,
      },
      {
        key: 'manDays',
        header: tr(vocab.manDays),
        align: 'end',
        cell: (row) => <span className="num">{formatQty(row.manDays)}</span>,
        sortValue: (row) => row.manDays,
        footer: <span className="num">{formatQty(summary.totalManDays)}</span>,
      },
      {
        key: 'cost',
        header: tr(m.labourCostOmr),
        align: 'end',
        cell: (row) => <Money value={row.cost} plain />,
        sortValue: (row) => row.cost,
        footer: <Money value={summary.totalCost} plain />,
      },
      {
        key: 'share',
        header: tr(m.shareOfCost),
        align: 'end',
        cell: (row) => <span className="num">{formatPct(ratioPct(row.cost, summary.totalCost))}</span>,
        sortValue: (row) => row.cost,
        hideBelow: 'sm',
      },
    ],
    [tr, summary],
  );

  /* ---------------------------------- page ---------------------------------- */
  const newButton =
    permissions.canLog && projects.some((candidate) => candidate.status === 'active') ? (
      <Button variant="primary" icon={Plus} onClick={() => startNew()} data-testid="new-site-log">
        {tr(m.newLog)}
      </Button>
    ) : undefined;

  const dialogs = (
    <>
      {creating ? (
        <SiteLogFormModal
          key={`new-${newParam}`}
          onClose={() => setParams({ new: null })}
          defaultProjectId={project?.id}
          {...(isDate(newParam) ? { defaultDate: newParam } : {})}
          onSaved={(log) => setParams({ new: null, log: log.id, project: log.projectId, month: monthKey(log.date) })}
          onOpenExisting={(log) => setParams({ new: null, log: log.id })}
        />
      ) : null}
      {editing ? (
        <SiteLogFormModal key={`edit-${editing.id}`} logId={editing.id} onClose={() => setParams({ edit: null })} onSaved={(log) => setParams({ edit: null, log: log.id })} />
      ) : null}
      {selected && !editing ? (
        <SiteLogDrawer key={selected.id} logId={selected.id} onClose={() => setParams({ log: null })} onAmend={(id) => setParams({ edit: id })} />
      ) : null}
    </>
  );

  if (!project) {
    return (
      <>
        <PageHeader title={tr(m.siteLogsTitle)} subtitle={tr(m.siteLogsSubtitle)} />
        <Panel>
          <EmptyState
            icon={HardHat}
            title={tr(m.noLiveProjectsTitle)}
            description={tr(m.noLiveProjectsBody)}
            action={<LinkButton to={path('projects')}>{tr(m.openProjects)}</LinkButton>}
          />
        </Panel>
        {dialogs}
      </>
    );
  }

  const todayEntry = entries.get(today);
  const onSite = project.status === 'active';
  const canLogHere = permissions.canLog && onSite;
  const firstMonth = monthKey(project.startDate);
  const thisMonth = monthKey(today);
  const shownMissing = missing.slice(-6);
  const periodLabel = tr(m.lastDays, { n: period });

  return (
    <>
      <PageHeader title={tr(m.siteLogsTitle)} subtitle={tr(m.siteLogsSubtitle)} actions={newButton} />

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <Field label={tr(vocab.project)} className="w-full sm:w-96">
            <Select
              name="project"
              value={project.id}
              onChange={(value) => setParams({ project: value, month: null })}
              options={projects.map((candidate) => ({ value: candidate.id, label: `${candidate.code} ${L(candidate)}` }))}
            />
          </Field>
          <SegmentedControl<`${PeriodDays}`>
            label={tr(m.period)}
            value={`${period}`}
            onChange={(value) => setParams({ period: value === '14' ? null : value })}
            options={PERIODS.map((days) => ({ value: `${days}` as `${PeriodDays}`, label: tr(m.periodOption, { n: days }) }))}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(m.kpiOnSiteToday)}
            value={todayEntry ? todayEntry.headcount : '—'}
            icon={Users}
            tone={todayEntry ? 'good' : onSite && !isRestDay(today) ? 'warn' : 'neutral'}
            hint={
              todayEntry
                ? tr(m.todayLogged, { time: time(todayEntry.log.loggedAt) })
                : !onSite
                  ? tr(m.todayNotOnSite)
                  : isRestDay(today)
                    ? tr(m.todayRest)
                    : tr(m.todayMissing)
            }
            {...(todayEntry ? { onClick: () => openLog(todayEntry.log) } : canLogHere ? { onClick: () => startNew(today) } : {})}
          />
          <StatTile
            label={tr(m.kpiManDays, { period: periodLabel })}
            value={formatQty(summary.totalManDays)}
            icon={ClipboardPen}
            hint={tr(m.kpiManDaysHint, { n: summary.logCount, avg: formatQty(summary.averageHeadcount, 1) })}
          />
          <StatTile
            label={tr(m.kpiLabourCost, { period: periodLabel })}
            value={<Money value={summary.totalCost} />}
            icon={Wallet}
            hint={tr(m.kpiLabourCostHint, { code: project.code })}
            to={path(`projects/${project.id}?tab=costs&source=site_log`)}
          />
          <StatTile
            label={tr(m.kpiProgress)}
            value={formatPct(progressNow)}
            icon={TrendingUp}
            hint={progressChange !== 0 ? tr(m.kpiProgressChange, { points: formatPoints(progressChange), period: periodLabel }) : tr(m.kpiProgressFlat, { period: periodLabel })}
            footer={<ProgressBar value={progressNow} size="sm" label={tr(m.weightedByValue)} />}
          />
        </div>

        {missing.length > 0 ? (
          <Alert tone="warn" title={counted(missing.length, m.missingDaysOne, m.missingDays)}>
            <p>{canLogHere ? tr(m.missingDaysBodyCanLog, { period: periodLabel }) : tr(m.missingDaysBody, { period: periodLabel })}</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {shownMissing.map((day) =>
                canLogHere ? (
                  <li key={day}>
                    <Button size="sm" icon={Plus} onClick={() => startNew(day)}>
                      {date(day, 'medium')}
                    </Button>
                  </li>
                ) : (
                  <li key={day} className="tabular rounded-md border border-warn/30 px-2 py-0.5 text-[13px] text-ink">
                    {date(day, 'medium')}
                  </li>
                ),
              )}
              {missing.length > shownMissing.length ? (
                <li className="self-center text-[13px]">{tr(m.andEarlier, { n: missing.length - shownMissing.length })}</li>
              ) : null}
            </ul>
          </Alert>
        ) : null}

        <Panel
          title={tr(m.diaryTitle)}
          subtitle={`${project.code} ${L(project)}`}
          padding="none"
          actions={
            <SegmentedControl<DiaryView>
              label={tr(m.diaryView)}
              size="sm"
              value={view}
              onChange={(value) => setParams({ view: value === 'calendar' ? null : value })}
              options={[
                { value: 'calendar', label: tr(m.viewCalendar), icon: CalendarDays, testId: 'diary-view-calendar' },
                { value: 'list', label: tr(m.viewList), icon: List, testId: 'diary-view-list' },
              ]}
            />
          }
        >
          {view === 'calendar' ? (
            <div className="flex flex-col gap-3 p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <IconButton
                    icon={ChevronLeft}
                    flipIcon
                    size="sm"
                    label={tr(m.previousMonth)}
                    disabled={month <= firstMonth}
                    onClick={() => setParams({ month: shiftMonth(month, -1) })}
                  />
                  <h3 className="min-w-36 px-1 text-center text-sm font-semibold text-ink" aria-live="polite">
                    {monthName(month, 'long')}
                  </h3>
                  <IconButton
                    icon={ChevronRight}
                    flipIcon
                    size="sm"
                    label={tr(m.nextMonth)}
                    disabled={month >= thisMonth}
                    onClick={() => setParams({ month: shiftMonth(month, 1) })}
                  />
                </div>
                {month !== thisMonth ? (
                  <Button size="sm" variant="ghost" onClick={() => setParams({ month: null })}>
                    {tr(m.thisMonth)}
                  </Button>
                ) : null}
              </div>
              <SiteDiaryCalendar project={project} month={month} entries={entries} today={today} canLog={canLogHere} onOpen={openLog} onNew={startNew} />
            </div>
          ) : (
            <DataTable
              bare
              caption={tr(m.diaryTitle)}
              columns={listColumns}
              rows={rows}
              rowKey={(row) => row.log.id}
              onRowClick={(row) => openLog(row.log)}
              initialSort={{ key: 'date', dir: 'desc' }}
              pageSize={15}
              search={{
                placeholder: tr(m.searchLogs),
                text: ({ log }) => `${log.number} ${log.date} ${log.progress_ar} ${log.progress_en} ${log.issues_ar} ${log.issues_en} ${userName(log.loggedBy)}`,
              }}
              empty={
                <EmptyState
                  icon={ClipboardPen}
                  title={tr(m.noLogsTitle)}
                  description={canLogHere ? tr(m.noLogsBody) : tr(m.noLogsBodyReadOnly)}
                  action={
                    canLogHere ? (
                      <Button size="sm" icon={Plus} onClick={() => startNew()}>
                        {tr(m.newLog)}
                      </Button>
                    ) : undefined
                  }
                />
              }
              csv={{
                filename: `${tr(m.siteLogsCsv)}-${project.code}-${lang}.csv`,
                headers: [
                  tr(m.reportNo),
                  tr(m.reportDate),
                  tr(m.projectCode),
                  tr(vocab.weather),
                  tr(vocab.headcount),
                  tr(vocab.manDays),
                  tr(m.labourCostOmr),
                  tr(m.boqProgress),
                  tr(m.progressNote),
                  tr(m.issuesDelays),
                  tr(m.loggedBy),
                ],
                row: ({ log, headcount, manDays }) => [
                  log.number,
                  log.date,
                  project.code,
                  tr(weatherLabels[log.weather]),
                  headcount,
                  manDays,
                  formatAmount(log.laborCost, { grouping: false }),
                  log.progressUpdates.length,
                  L(log, 'progress'),
                  L(log, 'issues'),
                  userName(log.loggedBy),
                ],
              }}
            />
          )}
        </Panel>

        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard
            title={tr(m.manpowerChartTitle)}
            subtitle={tr(m.manpowerChartSubtitle, { period: periodLabel })}
            legend={manpowerSeries}
            table={chartTable(manpowerData, manpowerSeries, { categoryHeader: tr(common.date), total: tr(common.total) })}
            footer={
              <div className="flex flex-wrap gap-x-8 gap-y-2">
                <Figure label={tr(vocab.manDays)}>
                  <span className="num">{formatQty(summary.totalManDays)}</span>
                </Figure>
                <Figure label={tr(m.labourCost)}>
                  <Money value={summary.totalCost} />
                </Figure>
                <Figure label={tr(m.avgHeadcount)}>
                  <span className="num">{formatQty(summary.averageHeadcount, 1)}</span>
                </Figure>
              </div>
            }
          >
            <BarChart
              data={manpowerData}
              series={manpowerSeries}
              mode="stacked"
              height={280}
              tooltipFormat={(value) => tr(m.workersCount, { n: value })}
              ariaLabel={tr(m.manpowerChartAria, { period: periodLabel })}
            />
          </ChartCard>

          <ChartCard
            title={tr(m.trendChartTitle)}
            subtitle={tr(m.trendChartSubtitle, { period: periodLabel })}
            table={chartTable(trendData, trendSeries, { categoryHeader: tr(common.date), format: (value) => formatPct(value) })}
            footer={tr(m.trendFooter)}
          >
            <LineChart
              data={trendData}
              series={trendSeries}
              area
              height={280}
              yMin={trendMin}
              valueFormat={(value) => `${value}%`}
              tooltipFormat={(value) => formatPct(value)}
              ariaLabel={tr(m.trendChartAria, { period: periodLabel })}
            />
          </ChartCard>
        </div>

        <Panel title={tr(m.byTradeTitle)} subtitle={tr(m.byTradeSubtitle, { period: periodLabel })} padding="none">
          <DataTable
            bare
            caption={tr(m.byTradeTitle)}
            columns={tradeColumns}
            rows={summary.byTrade}
            rowKey={(row) => row.trade}
            pageSize={0}
            initialSort={{ key: 'cost', dir: 'desc' }}
            empty={<EmptyState icon={Users} title={tr(m.noAttendanceInPeriod, { period: periodLabel })} />}
          />
        </Panel>
      </div>

      {dialogs}
    </>
  );
}
