/**
 * Project file — overview: contract summary, key dates, progress, financial position, cost by type against
 * budget, the latest site report, open requisitions and links into the project's other records.
 */
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  Boxes,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  CloudSun,
  Milestone,
  Tractor,
  Users,
  Vault,
  type LucideIcon,
} from 'lucide-react';
import { daysBetween, formatDate, formatNumber, todayISO } from '@/core/date';
import { BarChart, ChartCard, LineChart, chartTable, formatAxisOMR, type ChartDatum, type ChartSeries } from '@/core/charts';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import type { Baisa } from '@/core/types';
import { Alert, DataTable, EmptyState, KeyValue, LinkButton, Money, Panel, ProgressBar, StatTile, type Column } from '@/core/ui';
import {
  bilingualText,
  costTypeLabels,
  dlpEndDate,
  progressTrend,
  projectCostBreakdown,
  requisitionEstimate,
  useConstruction,
  vocab,
  weatherLabels,
  type CostType,
  type Project,
  type ProjectSummary,
} from '@/sectors/construction/data';
import { HandoverBadge, RequisitionStatusBadge } from '../components/bits';
import { useCounted, useDayCount, useMonthCount, usePermissions, useUserName } from '../hooks';
import { formatPct, isOpenRequisition, ltr, signOf } from '../lib';
import { m } from '../messages';

interface CostRow {
  type: CostType;
  budget: Baisa;
  actual: Baisa;
  variance: Baisa;
}

export function OverviewTab({ project, summary }: { project: Project; summary: ProjectSummary }) {
  const { tr, L, date, money, lang } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const userName = useUserName();
  const counted = useCounted();
  const dayCount = useDayCount();
  const monthCount = useMonthCount();
  const { canSeeBilling, canSeeSite } = usePermissions();
  const today = todayISO();

  const breakdown = useMemo(() => projectCostBreakdown(data, project.id), [data, project.id]);
  const trend = useMemo(() => progressTrend(data, project.id), [data, project.id]);
  const latestLog = useMemo(
    () => data.siteLogs.filter((log) => log.projectId === project.id).sort((a, b) => b.date.localeCompare(a.date))[0],
    [data.siteLogs, project.id],
  );
  const openRequisitions = useMemo(
    () =>
      data.requisitions
        .filter((requisition) => requisition.projectId === project.id && isOpenRequisition(requisition))
        .sort((a, b) => a.neededBy.localeCompare(b.neededBy))
        .map((requisition) => ({ requisition, estimate: requisitionEstimate(data, requisition) })),
    [data, project.id],
  );
  const counts = useMemo(
    () => ({
      requisitions: data.requisitions.filter((row) => row.projectId === project.id).length,
      siteLogs: data.siteLogs.filter((row) => row.projectId === project.id).length,
      equipment: data.equipmentAllocations.filter((row) => row.projectId === project.id && row.status === 'active').length,
      subcontracts: data.subcontractOrders.filter((row) => row.projectId === project.id).length,
      ipcs: data.ipcs.filter((row) => row.projectId === project.id).length,
      variations: data.variations.filter((row) => row.projectId === project.id).length,
    }),
    [data, project.id],
  );

  /* ------------------------------- key dates ------------------------------ */
  const duration = Math.max(1, daysBetween(project.startDate, project.handoverDate));
  const elapsedTo = project.practicalCompletionDate ?? today;
  const elapsedPct = Math.min(100, Math.max(0, (daysBetween(project.startDate, elapsedTo) / duration) * 100));
  const dlpEnd = dlpEndDate(project);

  /* ------------------------------ cost by type ---------------------------- */
  const costRows: CostRow[] = breakdown.byType.filter((row) => row.type !== 'other' || row.actual !== 0);
  const costSeries: ChartSeries[] = [
    { id: 'budget', label: tr(vocab.budget) },
    { id: 'actual', label: tr(vocab.actualCost) },
  ];
  const costData: ChartDatum[] = costRows.map((row) => {
    // "Other" costs have no budget line: leave the bar out instead of drawing a zero.
    const values: Record<string, number> = row.type === 'other' ? { actual: row.actual } : { budget: row.budget, actual: row.actual };
    return { key: row.type, label: tr(costTypeLabels[row.type]), values };
  });
  const costColumns: Column<CostRow>[] = [
    { key: 'type', header: tr(m.costType), cell: (row) => tr(costTypeLabels[row.type]) },
    { key: 'budget', header: tr(vocab.budget), align: 'end', cell: (row) => (row.type === 'other' ? '—' : <Money value={row.budget} plain />), footer: <Money value={breakdown.budget} plain /> },
    { key: 'actual', header: tr(vocab.actualCost), align: 'end', cell: (row) => <Money value={row.actual} plain />, footer: <Money value={breakdown.actual} plain /> },
    {
      key: 'variance',
      header: tr(vocab.variance),
      align: 'end',
      cell: (row) => <Money value={row.variance} plain />,
      footer: <Money value={breakdown.budget - breakdown.actual} plain />,
    },
    {
      key: 'used',
      header: tr(m.usedPct),
      align: 'end',
      cell: (row) => (row.budget > 0 ? <span className="num">{formatPct((row.actual / row.budget) * 100)}</span> : '—'),
      footer: breakdown.budget > 0 ? <span className="num">{formatPct(summary.costUsedPct)}</span> : '—',
    },
  ];

  /* ----------------------------- progress trend --------------------------- */
  const trendSeries: ChartSeries[] = [{ id: 'progress', label: tr(m.completion), color: 'accent' }];
  // Chart labels are drawn left to right, so the axis carries numeric dates (dd/mm/yyyy), the same in both languages.
  const trendData: ChartDatum[] = trend.map((point) => ({ key: point.date, label: formatDate(point.date, 'en', 'short'), values: { progress: Number(point.progressPct.toFixed(1)) } }));
  const pctFormat = (value: number) => `${formatNumber(value, { maxDecimals: 1 })}%`;

  /* ------------------------------ record links ---------------------------- */
  const records: { to: string; label: string; icon: LucideIcon; count: ReactNode; show: boolean }[] = [
    { to: 'requisitions', label: tr(m.linkRequisitions), icon: ClipboardList, count: counts.requisitions, show: true },
    { to: 'site-logs', label: tr(m.linkSiteLogs), icon: CalendarDays, count: counts.siteLogs, show: canSeeSite },
    { to: 'equipment', label: tr(m.linkEquipment), icon: Tractor, count: counts.equipment, show: canSeeSite },
    { to: 'subcontracts', label: tr(m.linkSubcontracts), icon: Boxes, count: counts.subcontracts, show: canSeeSite },
    { to: 'ipcs', label: tr(m.linkIpcs), icon: Milestone, count: counts.ipcs, show: canSeeBilling },
    { to: 'variations', label: tr(m.linkVariations), icon: ArrowLeftRight, count: counts.variations, show: canSeeBilling },
    { to: 'retention', label: tr(m.linkRetention), icon: Vault, count: <Money value={summary.retentionBalance} plain />, show: canSeeBilling },
  ];
  const projectQuery = `?project=${encodeURIComponent(project.id)}`;

  const signed = (value: Baisa) => ltr(`${signOf(value)}${money(Math.abs(value))}`);
  const boqGap = summary.boqTotal - summary.contractValue;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile
          label={tr(summary.approvedVariations !== 0 ? vocab.revisedContractValue : vocab.contractValue)}
          value={<Money value={summary.revisedContractValue} />}
          hint={
            summary.approvedVariations !== 0
              ? tr(m.revisedValueHint, { original: money(summary.contractValue), variations: signed(summary.approvedVariations) })
              : tr(m.noVariationsHint)
          }
        />
        <StatTile
          label={tr(vocab.progress)}
          value={formatPct(summary.progressPct)}
          hint={tr(m.workDoneHint, { amount: money(summary.workDone) })}
          footer={<ProgressBar size="sm" value={summary.progressPct} />}
        />
        <StatTile
          label={tr(m.certifiedToDate)}
          value={<Money value={summary.certifiedToDate} />}
          hint={tr(m.uncertifiedHint, { amount: money(summary.uncertifiedWork) })}
          to={canSeeBilling ? path(`ipcs${projectQuery}`) : undefined}
        />
        <StatTile label={tr(m.receivedToDate)} value={<Money value={summary.receivedToDate} />} hint={tr(m.outstandingHint, { amount: money(summary.outstanding) })} />
        <StatTile
          label={tr(m.retentionBalance)}
          value={<Money value={summary.retentionBalance} />}
          hint={tr(m.releasedHint, { amount: money(summary.retentionReleased) })}
          to={canSeeBilling ? path(`retention${projectQuery}`) : undefined}
        />
        <StatTile label={tr(m.advanceOutstanding)} value={<Money value={summary.advanceOutstanding} />} hint={tr(m.ofReceivedHint, { amount: money(summary.advanceReceived) })} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title={tr(m.contractSummary)}>
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(m.originalContract), value: <Money value={summary.contractValue} /> },
              { label: tr(m.approvedVariations), value: <Money value={summary.approvedVariations} /> },
              { label: tr(vocab.revisedContractValue), value: <Money value={summary.revisedContractValue} strong /> },
              ...(summary.pendingVariations !== 0 ? [{ label: tr(m.pendingVariations), value: <Money value={summary.pendingVariations} /> }] : []),
              { label: tr(m.boqTotal), value: <Money value={summary.boqTotal} /> },
            ]}
          />
          {boqGap !== 0 ? (
            <Alert tone="info" className="mt-3">
              {tr(m.boqDiffers, { amount: signed(boqGap) })}
            </Alert>
          ) : null}
          <h3 className="mt-5 mb-1 text-sm font-semibold text-ink">{tr(m.contractTerms)}</h3>
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(vocab.advancePayment), value: tr(m.pctOfContract, { pct: formatPct(project.advancePct) }) },
              { label: tr(vocab.advanceRecovery), value: tr(m.pctOfEachCertificate, { pct: formatPct(project.advanceRecoveryPct) }) },
              { label: tr(vocab.retention), value: tr(m.pctOfEachCertificate, { pct: formatPct(project.retentionPct) }) },
              ...(project.retentionCapPct !== undefined
                ? [{ label: tr(m.retentionCapPct), value: tr(m.pctOfContract, { pct: formatPct(project.retentionCapPct) }) }]
                : []),
              { label: tr(vocab.dlp), value: monthCount(project.dlpMonths) },
              { label: tr(m.paymentTermsDays), value: dayCount(project.paymentTermsDays) },
            ]}
          />
        </Panel>

        <Panel title={tr(m.keyDates)}>
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(vocab.startDate), value: <span className="tabular">{date(project.startDate)}</span> },
              {
                label: tr(vocab.handoverDate),
                value: (
                  <span className="inline-flex flex-col gap-1 ltr:items-end rtl:items-start">
                    <span className="tabular">{date(project.handoverDate)}</span>
                    {/* Once the works are complete the next row carries the practical completion date. */}
                    {project.status === 'completed' || project.status === 'closed' ? null : (
                      <HandoverBadge project={project} daysToHandover={summary.daysToHandover} size="sm" />
                    )}
                  </span>
                ),
              },
              {
                label: tr(vocab.practicalCompletion),
                value: project.practicalCompletionDate ? <span className="tabular">{date(project.practicalCompletionDate)}</span> : <span className="text-ink-2">{tr(m.notYet)}</span>,
              },
              { label: tr(m.dlpEnds), value: dlpEnd ? <span className="tabular">{date(dlpEnd)}</span> : <span className="text-ink-2">{tr(m.notYet)}</span> },
            ]}
          />
          <div className="mt-4 flex flex-col gap-3">
            <ProgressBar value={elapsedPct} tone="neutral" label={tr(m.timeElapsed, { pct: formatPct(elapsedPct) })} />
            <ProgressBar value={summary.progressPct} label={tr(m.progressOf, { pct: formatPct(summary.progressPct) })} />
          </div>
          <h3 className="mt-5 mb-2 text-sm font-semibold text-ink">{tr(m.team)}</h3>
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(m.siteEngineer), value: userName(project.siteEngineerId) },
              { label: tr(m.quantitySurveyor), value: userName(project.qsId) },
              { label: tr(vocab.client), value: L(project, 'clientName') },
              ...(project.clientContact ? [{ label: tr(m.clientContact), value: <bdi>{bilingualText(project, 'clientContact', lang)}</bdi> }] : []),
              ...(project.clientPhone ? [{ label: tr(m.clientPhone), value: <span className="num">{project.clientPhone}</span> }] : []),
            ]}
          />
        </Panel>

        <Panel title={tr(m.financialPosition)}>
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(m.workDoneToDate), value: <Money value={summary.workDone} /> },
              { label: tr(m.certifiedToDate), value: <Money value={summary.certifiedToDate} /> },
              { label: tr(m.uncertifiedWork), value: <Money value={summary.uncertifiedWork} /> },
            ]}
          />
          <KeyValue
            className="mt-3 border-t border-line-strong"
            columns={1}
            dense
            items={[
              { label: tr(m.invoicedToDate), value: <Money value={summary.invoicedToDate} /> },
              { label: tr(m.receivedToDate), value: <Money value={summary.receivedToDate} /> },
              { label: tr(m.outstandingFromClient), value: <Money value={summary.outstanding} strong /> },
            ]}
          />
          <KeyValue
            className="mt-3 border-t border-line-strong"
            columns={1}
            dense
            items={[
              { label: tr(m.retentionHeldTotal), value: <Money value={summary.retentionHeld} /> },
              { label: tr(m.retentionReleasedTotal), value: <Money value={summary.retentionReleased} /> },
              { label: tr(m.retentionBalance), value: <Money value={summary.retentionBalance} strong /> },
            ]}
          />
          <KeyValue
            className="mt-3 border-t border-line-strong"
            columns={1}
            dense
            items={[
              { label: tr(m.advanceReceived), value: <Money value={summary.advanceReceived} /> },
              { label: tr(m.advanceRecovered), value: <Money value={summary.advanceRecovered} /> },
              { label: tr(m.advanceOutstanding), value: <Money value={summary.advanceOutstanding} strong /> },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr(m.costChartTitle)}
          subtitle={tr(m.costSummarySubtitle)}
          legend={costSeries}
          table={chartTable(costData, costSeries, { categoryHeader: tr(m.costType), format: money })}
          footer={summary.accruedEquipment > 0 ? tr(m.accruedEquipment, { amount: money(summary.accruedEquipment) }) : undefined}
        >
          <BarChart data={costData} series={costSeries} mode="grouped" valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.costChartAria)} height={260} />
        </ChartCard>
        <Panel
          title={tr(m.costSummary)}
          padding="none"
          actions={
            <LinkButton to={path(`projects/${project.id}?tab=budget`)} size="sm" variant="ghost" iconEnd={ChevronRight} flipIcon>
              {tr(m.tabBudget)}
            </LinkButton>
          }
        >
          <DataTable caption={tr(m.costSummary)} columns={costColumns} rows={costRows} rowKey={(row) => row.type} pageSize={0} bare />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={tr(m.progressTrend)}
          subtitle={tr(m.progressTrendSubtitle)}
          table={chartTable(trendData, trendSeries, { categoryHeader: tr(common.date), format: pctFormat })}
        >
          <LineChart data={trendData} series={trendSeries} area valueFormat={pctFormat} tooltipFormat={pctFormat} ariaLabel={tr(m.progressTrendAria)} height={240} />
        </ChartCard>

        <Panel
          title={tr(m.latestSiteLog)}
          actions={
            canSeeSite ? (
              <LinkButton to={path(`site-logs${projectQuery}`)} size="sm" variant="ghost" iconEnd={ChevronRight} flipIcon>
                {tr(m.allSiteLogs)}
              </LinkButton>
            ) : undefined
          }
        >
          {latestLog ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
                <span className="font-medium text-ink">{date(latestLog.date, lang === 'ar' ? 'long' : 'weekday')}</span>
                <span className="inline-flex items-center gap-1.5">
                  <CloudSun className="size-3.5 text-ink-3" aria-hidden="true" />
                  {tr(weatherLabels[latestLog.weather])}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="size-3.5 text-ink-3" aria-hidden="true" />
                  {counted(latestLog.manpower.reduce((sum, row) => sum + row.count, 0), m.manOnSiteOne, m.manOnSite)}
                </span>
                <span>{tr(m.labourCostOfDay, { amount: money(latestLog.laborCost) })}</span>
              </div>
              <p className="text-sm text-ink">{L(latestLog, 'progress')}</p>
              {L(latestLog, 'issues') ? (
                <div className="rounded-md bg-canvas px-3 py-2">
                  <p className="text-[13px] font-medium text-ink-2">{tr(m.issuesNoted)}</p>
                  <p className="mt-0.5 text-sm text-ink">{L(latestLog, 'issues')}</p>
                </div>
              ) : null}
              <p className="text-[13px] text-ink-2">
                <span className="num">{latestLog.number}</span>{' '}
                <span className="ms-1">{userName(latestLog.loggedBy)}</span>
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-2">{tr(m.noSiteLog)}</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title={tr(m.openRequisitions)}
          padding="none"
          actions={
            <LinkButton to={path(`requisitions${projectQuery}`)} size="sm" variant="ghost" iconEnd={ChevronRight} flipIcon>
              {tr(m.allRequisitions)}
            </LinkButton>
          }
        >
          {openRequisitions.length === 0 ? (
            <EmptyState icon={ClipboardList} title={tr(m.noOpenRequisitions)} className="py-8" />
          ) : (
            <ul className="divide-y divide-line">
              {openRequisitions.map(({ requisition, estimate }) => (
                <li key={requisition.id}>
                  <Link
                    to={path(`requisitions${projectQuery}&mr=${encodeURIComponent(requisition.id)}`)}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-sunken/50 focus-visible:outline-offset-[-2px]"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="num self-start text-sm font-medium text-accent-ink">{requisition.number}</span>
                      <span className="text-[13px] text-ink-2">
                        {tr(vocab.neededBy)} <span className="tabular">{date(requisition.neededBy, 'short')}</span>
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Money value={estimate.totalCost} className="text-sm" />
                      <RequisitionStatusBadge status={requisition.status} size="sm" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={tr(m.projectScreens)} padding="none">
          <ul className="divide-y divide-line">
            {records
              .filter((record) => record.show)
              .map((record) => (
                <li key={record.to}>
                  <Link
                    to={path(`${record.to}${projectQuery}`)}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm text-ink hover:bg-sunken/50 focus-visible:outline-offset-[-2px]"
                  >
                    <record.icon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{record.label}</span>
                    <span className="num text-[13px] text-ink-2">{record.count}</span>
                    <ChevronRight className="rtl-flip size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  </Link>
                </li>
              ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
