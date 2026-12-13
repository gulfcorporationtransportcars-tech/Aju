/**
 * Project & BOQ registry: every contract with its value (original and revised), dates, weighted progress,
 * cost against budget and what has been certified and received. Cards for scanning, a table for sorting and export.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarDays, HardHat, LayoutGrid, MapPin, Plus, Table2 } from 'lucide-react';
import { formatAmount } from '@/core/money';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import {
  Button,
  DataTable,
  EmptyState,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  ProgressBar,
  SearchInput,
  SegmentedControl,
  StatTile,
  Tabs,
  matchesSearch,
  type Column,
  type TabItem,
  type Tone,
} from '@/core/ui';
import {
  budgetAlerts,
  divisionDashboard,
  projectStatusLabels,
  projectSummary,
  projectTypeLabels,
  useConstruction,
  vocab,
  type BudgetAlert,
  type BudgetAlertKind,
  type Project,
  type ProjectStatus,
  type ProjectSummary,
} from '@/sectors/construction/data';
import { BudgetAlertBadge, CostProgressBars, HandoverBadge, ProjectStatusBadge } from './components/bits';
import { ProjectFormModal } from './components/ProjectFormModal';
import { useCounted, usePermissions, useUrlState } from './hooks';
import { LIST_SEP, PROJECT_STATUSES, formatPct, ltr, signOf } from './lib';
import { m } from './messages';

type StatusFilter = ProjectStatus | 'all';
type View = 'cards' | 'table';

const STATUS_ORDER: Record<ProjectStatus, number> = { active: 0, on_hold: 1, planning: 2, completed: 3, closed: 4 };
const isStatus = (value: string | null): value is ProjectStatus => value !== null && (PROJECT_STATUSES as readonly string[]).includes(value);

/** Tone of the cost bar: red once the project is over budget, amber while any alert is open, otherwise quiet. */
function costTone(summary: ProjectSummary): Tone {
  if (summary.actual.total > summary.budget.total) return 'bad';
  return summary.alertCount > 0 ? 'warn' : 'neutral';
}

/** The most serious open alert of each project: an item over budget outranks cost running ahead of progress. */
function worstAlerts(alerts: readonly BudgetAlert[]): Map<string, BudgetAlertKind> {
  const worst = new Map<string, BudgetAlertKind>();
  for (const alert of alerts) {
    if (alert.kind === 'over_budget' || !worst.has(alert.project.id)) worst.set(alert.project.id, alert.kind);
  }
  return worst;
}

export default function ProjectsPage() {
  const { tr, L, lang, date, money } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const data = useConstruction();
  const { canManageProjects } = usePermissions();
  const [params, setParams] = useUrlState();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const counted = useCounted();
  useDocumentTitle(tr(m.registryTitle));

  const status: StatusFilter = isStatus(params.get('status')) ? (params.get('status') as ProjectStatus) : 'all';
  const view: View = params.get('view') === 'table' ? 'table' : 'cards';

  const summaries = useMemo(
    () =>
      data.projects
        .map((project) => projectSummary(data, project))
        .filter((summary): summary is ProjectSummary => summary !== undefined)
        .sort(
          (a, b) =>
            STATUS_ORDER[a.project.status] - STATUS_ORDER[b.project.status] || a.project.handoverDate.localeCompare(b.project.handoverDate),
        ),
    [data],
  );

  const counts = useMemo(() => {
    const byStatus: Record<StatusFilter, number> = { all: summaries.length, planning: 0, active: 0, on_hold: 0, completed: 0, closed: 0 };
    for (const summary of summaries) byStatus[summary.project.status] += 1;
    return byStatus;
  }, [summaries]);

  const visible = useMemo(
    () =>
      summaries.filter(({ project }) => {
        if (status !== 'all' && project.status !== status) return false;
        return matchesSearch(
          `${project.code} ${project.name_ar} ${project.name_en} ${project.clientName_ar} ${project.clientName_en} ${project.location_ar} ${project.location_en} ${project.wilayat_ar} ${project.wilayat_en}`,
          query,
        );
      }),
    [summaries, status, query],
  );

  const alerts = useMemo(() => budgetAlerts(data), [data]);
  const worst = useMemo(() => worstAlerts(alerts), [alerts]);

  const kpis = useMemo(() => {
    const dashboard = divisionDashboard(data);
    const open = summaries.filter(({ project }) => project.status === 'planning' || project.status === 'active' || project.status === 'on_hold');
    return {
      active: dashboard.activeProjects.length,
      averageProgress: dashboard.averageProgressPct,
      openCount: open.length,
      inHand: open.reduce((sum, summary) => sum + summary.revisedContractValue, 0),
      certified: summaries.reduce((sum, summary) => sum + summary.certifiedToDate, 0),
      received: summaries.reduce((sum, summary) => sum + summary.receivedToDate, 0),
      alerts: alerts.length,
      alertProjects: new Set(alerts.map((alert) => alert.project.id)).size,
      overBudget: alerts.some((alert) => alert.kind === 'over_budget'),
    };
  }, [data, summaries, alerts]);

  const totals = useMemo(
    () => ({
      revised: visible.reduce((sum, summary) => sum + summary.revisedContractValue, 0),
      certified: visible.reduce((sum, summary) => sum + summary.certifiedToDate, 0),
      received: visible.reduce((sum, summary) => sum + summary.receivedToDate, 0),
    }),
    [visible],
  );

  const open = (project: Project) => navigate(path(`projects/${project.id}`));

  const tabs: TabItem<StatusFilter>[] = [
    { id: 'all', label: tr(common.all), badge: counts.all },
    ...PROJECT_STATUSES.map((value) => ({ id: value, label: tr(projectStatusLabels[value]), badge: counts[value] })),
  ];

  const columns = useMemo<Column<ProjectSummary>[]>(
    () => [
      {
        key: 'project',
        header: tr(vocab.project),
        cell: ({ project }) => (
          <span className="flex max-w-56 min-w-40 flex-col">
            <Link to={path(`projects/${project.id}`)} className="font-medium text-accent-ink hover:underline">
              {L(project)}
            </Link>
            <span className="text-[13px] text-ink-2">
              <span className="num">{project.code}</span> {tr(projectTypeLabels[project.type])}
            </span>
          </span>
        ),
        sortValue: ({ project }) => L(project),
      },
      {
        key: 'client',
        header: tr(vocab.client),
        cell: ({ project }) => (
          <span className="flex max-w-44 min-w-32 flex-col">
            <span>{L(project, 'clientName')}</span>
            <span className="text-[13px] text-ink-2">{L(project, 'location')}</span>
          </span>
        ),
        sortValue: ({ project }) => L(project, 'clientName'),
        hideBelow: 'md',
      },
      {
        key: 'contract',
        header: tr(vocab.contractValue),
        align: 'end',
        cell: (summary) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={summary.revisedContractValue} plain />
            {summary.approvedVariations !== 0 ? (
              <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.originalValue, { amount: ltr(formatAmount(summary.contractValue)) })}</span>
            ) : null}
          </span>
        ),
        sortValue: (summary) => summary.revisedContractValue,
        footer: <Money value={totals.revised} plain />,
      },
      {
        key: 'handover',
        header: tr(vocab.handoverDate),
        cell: (summary) => (
          <span className="flex flex-col items-start gap-1">
            <span className="tabular whitespace-nowrap">{date(summary.project.handoverDate, 'short')}</span>
            <HandoverBadge project={summary.project} daysToHandover={summary.daysToHandover} size="sm" />
          </span>
        ),
        sortValue: ({ project }) => project.handoverDate,
      },
      { key: 'status', header: tr(common.status), cell: ({ project }) => <ProjectStatusBadge status={project.status} size="sm" />, sortValue: ({ project }) => STATUS_ORDER[project.status] },
      {
        key: 'progress',
        header: tr(m.costAndProgress),
        cell: (summary) => (
          <span className="flex min-w-40 flex-col items-start gap-1.5">
            <CostProgressBars
              className="w-full"
              usedPct={summary.costUsedPct}
              progressPct={summary.progressPct}
              alert={summary.alertCount > 0 ? (summary.actual.total > summary.budget.total ? 'over_budget' : 'ahead_of_progress') : null}
              hasBudget={summary.budget.total > 0}
            />
            {summary.alertCount > 0 ? <BudgetAlertBadge kind={worst.get(summary.project.id) ?? 'ahead_of_progress'} size="sm" /> : null}
          </span>
        ),
        sortValue: (summary) => summary.progressPct,
      },
      {
        key: 'certified',
        header: tr(m.certifiedToDate),
        align: 'end',
        cell: (summary) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={summary.certifiedToDate} plain />
            <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.receivedHint, { amount: ltr(formatAmount(summary.receivedToDate)) })}</span>
          </span>
        ),
        sortValue: (summary) => summary.certifiedToDate,
        footer: (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={totals.certified} plain />
            <span className="text-xs font-normal whitespace-nowrap text-ink-2">{tr(m.receivedHint, { amount: ltr(formatAmount(totals.received)) })}</span>
          </span>
        ),
      },
    ],
    [tr, L, date, path, totals, worst],
  );

  const emptyFiltered = (
    <EmptyState
      icon={HardHat}
      title={tr(m.noProjectsInStatus)}
      description={tr(m.noProjectsInStatusBody)}
      action={
        <Button
          size="sm"
          onClick={() => {
            setQuery('');
            setParams({ status: null });
          }}
        >
          {tr(m.showAllProjects)}
        </Button>
      }
    />
  );

  return (
    <>
      <PageHeader
        title={tr(m.registryTitle)}
        subtitle={tr(m.registrySubtitle)}
        actions={
          canManageProjects ? (
            <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
              {tr(m.newProject)}
            </Button>
          ) : undefined
        }
      />

      {summaries.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState
            icon={HardHat}
            title={tr(m.noProjectsTitle)}
            description={tr(m.noProjectsBody)}
            action={
              canManageProjects ? (
                <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
                  {tr(m.newProject)}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label={tr(m.activeProjects)}
              value={kpis.active}
              icon={HardHat}
              hint={kpis.active > 0 ? tr(m.averageProgress, { pct: formatPct(kpis.averageProgress) }) : undefined}
              onClick={() => setParams({ status: 'active' })}
            />
            <StatTile label={tr(m.contractsInHand)} value={<Money value={kpis.inHand} />} hint={counted(kpis.openCount, m.contractsInHandHintOne, m.contractsInHandHint)} />
            <StatTile label={tr(m.certifiedToDate)} value={<Money value={kpis.certified} />} hint={tr(m.receivedHint, { amount: money(kpis.received) })} />
            <StatTile
              label={tr(m.budgetAlerts)}
              value={kpis.alerts}
              tone={kpis.alerts === 0 ? 'good' : kpis.overBudget ? 'bad' : 'warn'}
              hint={kpis.alerts === 0 ? tr(m.budgetAlertsNone) : counted(kpis.alertProjects, m.budgetAlertsHintOne, m.budgetAlertsHint)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Tabs
              className="min-w-0 flex-1 basis-[40rem]"
              variant="pills"
              label={tr(m.statusFilter)}
              tabs={tabs}
              value={status}
              onChange={(value) => setParams({ status: value === 'all' ? null : value })}
            />
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchProjects)} aria-label={tr(m.searchProjects)} className="w-full sm:w-72" />
              <SegmentedControl
                label={tr(m.viewMode)}
                value={view}
                onChange={(value) => setParams({ view: value === 'table' ? 'table' : null })}
                options={[
                  { value: 'cards', label: tr(m.viewCards), icon: LayoutGrid },
                  { value: 'table', label: tr(m.viewTable), icon: Table2 },
                ]}
              />
            </div>
          </div>

          {view === 'cards' ? (
            visible.length === 0 ? (
              <div className="rounded-lg border border-line bg-surface">{emptyFiltered}</div>
            ) : (
              <div className="grid gap-4 xl:grid-cols-2">
                {visible.map((summary) => (
                  <ProjectCard key={summary.project.id} summary={summary} alert={worst.get(summary.project.id) ?? null} />
                ))}
              </div>
            )
          ) : (
            <DataTable
              caption={tr(m.registryTitle)}
              columns={columns}
              rows={visible}
              rowKey={(summary) => summary.project.id}
              onRowClick={(summary) => open(summary.project)}
              pageSize={20}
              empty={emptyFiltered}
              csv={{
                filename: `${tr(m.projectsCsv)}-${lang}.csv`,
                headers: [
                  tr(m.projectCode),
                  tr(m.projectName),
                  tr(vocab.client),
                  tr(common.type),
                  tr(vocab.siteLocation),
                  tr(common.status),
                  tr(vocab.startDate),
                  tr(vocab.handoverDate),
                  tr(m.originalContract),
                  tr(m.approvedVariations),
                  tr(vocab.revisedContractValue),
                  `${tr(vocab.progress)} %`,
                  tr(vocab.budget),
                  tr(vocab.actualCost),
                  `${tr(m.costUsed)} %`,
                  tr(m.certifiedToDate),
                  tr(m.receivedToDate),
                ],
                row: (summary) => [
                  summary.project.code,
                  L(summary.project),
                  L(summary.project, 'clientName'),
                  tr(projectTypeLabels[summary.project.type]),
                  L(summary.project, 'location'),
                  tr(projectStatusLabels[summary.project.status]),
                  summary.project.startDate,
                  summary.project.handoverDate,
                  formatAmount(summary.contractValue, { grouping: false }),
                  formatAmount(summary.approvedVariations, { grouping: false }),
                  formatAmount(summary.revisedContractValue, { grouping: false }),
                  Number(summary.progressPct.toFixed(1)),
                  formatAmount(summary.budget.total, { grouping: false }),
                  formatAmount(summary.actual.total, { grouping: false }),
                  Number(summary.costUsedPct.toFixed(1)),
                  formatAmount(summary.certifiedToDate, { grouping: false }),
                  formatAmount(summary.receivedToDate, { grouping: false }),
                ],
              }}
            />
          )}
        </div>
      )}

      {creating ? (
        <ProjectFormModal open onClose={() => setCreating(false)} onSaved={(project) => navigate(path(`projects/${project.id}?tab=boq`))} />
      ) : null}
    </>
  );
}

function ProjectCard({ summary, alert }: { summary: ProjectSummary; alert: BudgetAlertKind | null }) {
  const { tr, L, date, money } = useI18n();
  const counted = useCounted();
  const { path } = useWorkspace();
  const { project } = summary;
  const href = path(`projects/${project.id}`);
  const hasBudget = summary.budget.total > 0;
  const variations = summary.approvedVariations;

  return (
    <article className="flex min-w-0 flex-col rounded-lg border border-line bg-surface" aria-label={L(project)}>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-56">
            <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-ink-2">
              <span className="num font-medium text-ink">{project.code}</span>
              <span>{tr(projectTypeLabels[project.type])}</span>
            </p>
            <h2 className="mt-0.5 text-base font-semibold text-ink">
              <Link to={href} className="rounded-sm hover:text-accent-ink hover:underline">
                {L(project)}
              </Link>
            </h2>
            <p className="text-sm text-ink-2">{L(project, 'clientName')}</p>
          </div>
          <ProjectStatusBadge status={project.status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span className="min-w-0">{L(project, 'location')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <CalendarDays className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span className="tabular">{date(project.startDate, 'short')}</span>
            <ArrowRight className="rtl-flip size-3 shrink-0 text-ink-3" aria-label={tr(common.to)} />
            <span className="tabular">{date(project.handoverDate, 'short')}</span>
          </span>
          <HandoverBadge project={project} daysToHandover={summary.daysToHandover} size="sm" />
        </div>
      </div>

      <div className="grid gap-x-6 gap-y-4 border-t border-line p-4 sm:grid-cols-2">
        <div className="min-w-0">
          <ProgressBar value={summary.progressPct} label={tr(m.progressOf, { pct: formatPct(summary.progressPct) })} />
          <p className="mt-1.5 text-[13px] text-ink-2">{tr(m.workDoneHint, { amount: money(summary.workDone) })}</p>
        </div>
        <div className="min-w-0">
          <ProgressBar
            value={summary.costUsedPct}
            tone={costTone(summary)}
            label={hasBudget ? tr(m.costUsedOf, { pct: formatPct(summary.costUsedPct) }) : tr(m.noBudgetYet)}
          />
          {hasBudget ? (
            <p className="mt-1.5 text-[13px] text-ink-2">
              {tr(m.actualOf, { amount: money(summary.actual.total) })}
              {tr(LIST_SEP)}
              {tr(m.budgetOf, { amount: money(summary.budget.total) })}
            </p>
          ) : null}
          {summary.alertCount > 0 ? (
            <Link to={`${href}?tab=budget&alerts=1`} className="mt-1.5 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md text-[13px] text-ink-2 hover:text-ink">
              <BudgetAlertBadge kind={alert ?? 'ahead_of_progress'} size="sm" />
              <span className="underline underline-offset-2">{counted(summary.alertCount, m.alertsCountOne, m.alertsCount)}</span>
            </Link>
          ) : hasBudget ? (
            <p className="mt-1.5">
              <BudgetAlertBadge kind={null} size="sm" />
            </p>
          ) : null}
        </div>
      </div>

      <div className="border-t border-line p-4">
        <KeyValue
          columns={3}
          dense
          items={[
            {
              label: tr(variations !== 0 ? vocab.revisedContractValue : vocab.contractValue),
              value: (
                <span className="flex flex-col items-start">
                  <Money value={summary.revisedContractValue} strong />
                  {variations !== 0 ? (
                    <span className="text-xs font-normal text-ink-2">
                      {tr(m.originalValue, { amount: ltr(formatAmount(summary.contractValue)) })}
                      {tr(LIST_SEP)}
                      {tr(m.variationsValue, { amount: ltr(`${signOf(variations)}${formatAmount(Math.abs(variations))}`) })}
                    </span>
                  ) : null}
                </span>
              ),
            },
            { label: tr(m.certifiedToDate), value: <Money value={summary.certifiedToDate} /> },
            { label: tr(m.receivedToDate), value: <Money value={summary.receivedToDate} /> },
          ]}
        />
      </div>

      <div className="mt-auto flex justify-end border-t border-line px-3 py-2">
        <LinkButton to={href} variant="ghost" size="sm" iconEnd={ArrowRight} flipIcon aria-label={`${tr(m.openProjectFile)}: ${L(project)}`}>
          {tr(m.openProjectFile)}
        </LinkButton>
      </div>
    </article>
  );
}
