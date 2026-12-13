/**
 * Project file: the header (code, status, client, site) with the actions the role may take, and four tabs —
 * overview, bill of quantities, budget vs actual and the job cost ledger — deep-linkable with `?tab=`.
 */
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ClipboardList, HardHat, MapPin, Pencil, UserRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Button, EmptyState, LinkButton, PageHeader, Tabs, type TabItem } from '@/core/ui';
import { projectSummary, projectTypeLabels, useConstruction } from '@/sectors/construction/data';
import { ProjectStatusBadge } from './components/bits';
import { ProjectFormModal } from './components/ProjectFormModal';
import { ProjectStatusMenu } from './components/ProjectStatusMenu';
import { usePermissions, useUrlState } from './hooks';
import { parseProjectTab, type ProjectTab } from './lib';
import { m } from './messages';
import { BoqTab } from './tabs/BoqTab';
import { BudgetTab } from './tabs/BudgetTab';
import { CostLedgerTab } from './tabs/CostLedgerTab';
import { OverviewTab } from './tabs/OverviewTab';

const PANEL_ID = 'project-file-panel';

export default function ProjectDetailPage() {
  const { id } = useParams();
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const { canManageProjects, canRequisition } = usePermissions();
  const [params, setParams] = useUrlState();
  const [editing, setEditing] = useState(false);

  // A project can be opened by its id or by its code (`PRJ-2026-004`), whichever a link carries.
  const project = useMemo(() => data.projects.find((candidate) => candidate.id === id || candidate.code === id), [data.projects, id]);
  const summary = useMemo(() => (project ? projectSummary(data, project) : undefined), [data, project]);
  const itemCount = useMemo(() => (project ? data.boqItems.filter((item) => item.projectId === project.id).length : 0), [data.boqItems, project]);
  useDocumentTitle(project ? L(project) : tr(m.projectNotFoundTitle));

  if (!project || !summary) {
    return (
      <>
        <PageHeader title={tr(m.projectNotFoundTitle)} back={{ to: path('projects'), label: tr(m.backToProjects) }} />
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState
            icon={HardHat}
            title={tr(m.projectNotFoundTitle)}
            description={tr(m.projectNotFoundBody)}
            action={
              <LinkButton to={path('projects')} variant="primary">
                {tr(m.backToProjects)}
              </LinkButton>
            }
          />
        </div>
      </>
    );
  }

  const tab = parseProjectTab(params.get('tab'));
  const tabs: TabItem<ProjectTab>[] = [
    { id: 'overview', label: tr(m.tabOverview) },
    { id: 'boq', label: tr(m.tabBoq), badge: itemCount || undefined },
    { id: 'budget', label: tr(m.tabBudget), badge: summary.alertCount || undefined },
    { id: 'costs', label: tr(m.tabCosts) },
  ];

  return (
    <>
      <PageHeader
        back={{ to: path('projects'), label: tr(m.backToProjects) }}
        title={L(project)}
        meta={
          <>
            <span className="num font-medium text-ink">{project.code}</span>
            <ProjectStatusBadge status={project.status} />
            <span>{tr(projectTypeLabels[project.type])}</span>
            <span className="inline-flex items-center gap-1.5">
              <UserRound className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
              {L(project, 'clientName')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
              {L(project, 'location')}
            </span>
          </>
        }
        actions={
          <>
            {canRequisition && project.status === 'active' ? (
              <LinkButton to={path(`requisitions?project=${encodeURIComponent(project.id)}&new=1`)} icon={ClipboardList}>
                {tr(m.newRequisitionForProject)}
              </LinkButton>
            ) : null}
            {canManageProjects && project.status !== 'closed' ? (
              <Button icon={Pencil} onClick={() => setEditing(true)}>
                {tr(m.editProject)}
              </Button>
            ) : null}
            {canManageProjects ? <ProjectStatusMenu project={project} /> : null}
          </>
        }
      />

      <Tabs
        className="mb-4"
        label={tr(m.projectTabs)}
        tabs={tabs}
        value={tab}
        panelId={PANEL_ID}
        // A tab's own filters (`alerts`, `type`, `source`, `item`) do not follow the user to another tab.
        onChange={(next) => setParams({ tab: next === 'overview' ? null : next, alerts: null, type: null, source: null, item: null })}
      />
      <div id={PANEL_ID} role="tabpanel">
        {/* The panel's own heading, so the tab's section headings (h3) do not jump from the page title (h1). */}
        <h2 className="sr-only">{tabs.find((item) => item.id === tab)?.label}</h2>
        {tab === 'overview' ? <OverviewTab project={project} summary={summary} /> : null}
        {tab === 'boq' ? <BoqTab project={project} /> : null}
        {tab === 'budget' ? <BudgetTab project={project} /> : null}
        {tab === 'costs' ? <CostLedgerTab project={project} /> : null}
      </div>

      {editing ? <ProjectFormModal open onClose={() => setEditing(false)} project={project} /> : null}
    </>
  );
}
