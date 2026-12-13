/**
 * Variation orders — `variations` (honours `?project=`, `?status=` and `?vo=`).
 * The contract value of each project (original → approved variations → revised), the register of variations
 * with their decision and completion, and the actions: propose (QS, manager), approve / reject (manager only),
 * set completion % (QS, manager).
 */
import { useMemo, useState } from 'react';
import { ArrowLeftRight, CircleCheck, CircleX, Plus, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { sumBy } from '@/core/money';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import {
  Alert,
  Button,
  DataTable,
  EmptyState,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  SegmentedControl,
  type Column,
} from '@/core/ui';
import {
  previewIpc,
  projectSummary,
  reasonText,
  useConstruction,
  variationStatusLabels,
  vocab,
  type Project,
  type ProjectSummary,
  type VariationOrder,
} from '@/sectors/construction/data';
import { ProjectCell, ProjectFilter, SignedAmount, VariationStatusBadge } from './components/bits';
import { ApproveVariationDialog, CompletionDialog, RejectVariationDialog, VariationFormModal } from './components/VariationDialogs';
import { VariationDrawer } from './components/VariationDrawer';
import { usePermissions, useProjectFilter, useUrlState, useUserName } from './hooks';
import {
  VARIATION_STATUSES,
  acceptsVariations,
  csvAmount,
  formatPct,
  parseVariationFilter,
  sortVariations,
  variationTotals,
  type VariationFilter,
} from './lib';
import { m } from './messages';

interface Row {
  variation: VariationOrder;
  project: Project | undefined;
  /** Amount × completion %, as the data layer bills it; `undefined` until the variation is approved. */
  valueDone: Baisa | undefined;
}

type Action = { kind: 'approve' | 'reject' | 'completion'; variation: VariationOrder } | null;

export default function VariationsPage() {
  const { tr, L, date, lang } = useI18n();
  const userName = useUserName();
  const vat = useVat();
  const data = useConstruction();
  const permissions = usePermissions();
  const { projects, project, projectId, setProject } = useProjectFilter();
  const [params, setParams] = useUrlState();
  const filter = parseVariationFilter(params.get('status'));
  useDocumentTitle(tr(m.variationsTitle));

  const [formOpen, setFormOpen] = useState(false);
  const [action, setAction] = useState<Action>(null);

  /** Billable value of every approved variation, straight from the data layer's certificate computation. */
  const valueDone = useMemo(() => {
    const values = new Map<string, Baisa>();
    for (const candidate of data.projects) {
      for (const entry of previewIpc(data, candidate.id, vat.ratePct)?.variations ?? []) values.set(entry.variationId, entry.value);
    }
    return values;
  }, [data, vat.ratePct]);

  const scoped = useMemo<Row[]>(() => {
    const byId = new Map(data.projects.map((candidate) => [candidate.id, candidate]));
    return sortVariations(data.variations.filter((variation) => !projectId || variation.projectId === projectId)).map((variation) => ({
      variation,
      project: byId.get(variation.projectId),
      valueDone: valueDone.get(variation.id),
    }));
  }, [data.variations, data.projects, projectId, valueDone]);
  const rows = useMemo(() => (filter === 'all' ? scoped : scoped.filter((row) => row.variation.status === filter)), [scoped, filter]);
  const totals = useMemo(() => variationTotals(rows.map((row) => row.variation)), [rows]);
  const counts = useMemo(() => {
    const result: Record<VariationFilter, number> = { all: scoped.length, proposed: 0, approved: 0, rejected: 0 };
    for (const row of scoped) result[row.variation.status] += 1;
    return result;
  }, [scoped]);

  /** Contract values: the selected project, or every project that takes variations or already has some. */
  const contracts = useMemo<ProjectSummary[]>(() => {
    const withVariations = new Set(data.variations.map((variation) => variation.projectId));
    const result: ProjectSummary[] = [];
    for (const candidate of projects) {
      if (projectId ? candidate.id !== projectId : !acceptsVariations(candidate) && !withVariations.has(candidate.id)) continue;
      const summary = projectSummary(data, candidate);
      if (summary) result.push(summary);
    }
    return result;
  }, [data, projects, projectId]);

  const selectedId = params.get('vo');
  const selected = selectedId ? data.variations.find((variation) => variation.id === selectedId || variation.number === selectedId) : undefined;
  const projectOf = (variation: VariationOrder | undefined | null) =>
    variation ? data.projects.find((candidate) => candidate.id === variation.projectId) : undefined;
  // The dialogs follow the live record, so a figure changed by an action is never shown stale.
  const live = (variation: VariationOrder | undefined) => (variation ? (data.variations.find((candidate) => candidate.id === variation.id) ?? null) : null);

  const contractColumns: Column<ProjectSummary>[] = [
    {
      key: 'project',
      header: tr(vocab.project),
      cell: (summary) => (
        <span className="flex flex-col">
          <ProjectCell project={summary.project} />
          {/* On a phone the original-value column is hidden, so the figure rides along with the project. */}
          <span className="mt-0.5 text-xs text-ink-2 sm:hidden">
            {tr(m.originalContract)} <Money value={summary.contractValue} plain />
          </span>
        </span>
      ),
      sortValue: (summary) => summary.project.code,
      footer: contracts.length > 1 ? tr(common.total) : undefined,
    },
    {
      key: 'original',
      header: tr(m.originalContract),
      align: 'end',
      cell: (summary) => <Money value={summary.contractValue} plain />,
      sortValue: (summary) => summary.contractValue,
      footer: contracts.length > 1 ? <Money value={sumBy(contracts, (summary) => summary.contractValue)} plain /> : undefined,
      hideBelow: 'sm',
    },
    {
      key: 'approved',
      header: tr(m.approvedVariations),
      align: 'end',
      cell: (summary) => <SignedAmount value={summary.approvedVariations} />,
      sortValue: (summary) => summary.approvedVariations,
      footer: contracts.length > 1 ? <SignedAmount value={sumBy(contracts, (summary) => summary.approvedVariations)} /> : undefined,
    },
    {
      key: 'revised',
      header: tr(vocab.revisedContractValue),
      align: 'end',
      cell: (summary) => <Money value={summary.revisedContractValue} plain strong />,
      sortValue: (summary) => summary.revisedContractValue,
      footer: contracts.length > 1 ? <Money value={sumBy(contracts, (summary) => summary.revisedContractValue)} plain /> : undefined,
    },
    {
      key: 'pending',
      header: tr(m.awaitingDecision),
      align: 'end',
      cell: (summary) => (summary.pendingVariations === 0 ? <span className="text-ink-3">—</span> : <SignedAmount value={summary.pendingVariations} className="text-ink-2" />),
      sortValue: (summary) => summary.pendingVariations,
      footer: contracts.length > 1 ? <SignedAmount value={sumBy(contracts, (summary) => summary.pendingVariations)} /> : undefined,
      hideBelow: 'sm',
    },
  ];

  const columns = useMemo<Column<Row>[]>(
    () => [
      {
        // The variation, the day it was proposed and — when every project is listed — the project it belongs to.
        key: 'number',
        header: tr(m.colVariation),
        cell: ({ variation, project: owner }) => (
          <span className="flex flex-col items-start gap-0.5">
            <span className="num font-medium whitespace-nowrap text-accent-ink">{variation.number}</span>
            {projectId || !owner ? null : (
              <span className="max-w-40 truncate text-xs text-ink" title={L(owner)}>
                {L(owner)}
              </span>
            )}
            <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.proposedShort, { date: date(variation.proposedDate, 'short') })}</span>
            {/* On a phone the description column is hidden so the amount stays in view. */}
            <span className="line-clamp-2 max-w-44 text-xs text-ink sm:hidden">{L(variation, 'description')}</span>
            {/* On a phone the status column is off-screen, so the status rides along with the number. */}
            <span className="mt-0.5 sm:hidden">
              <VariationStatusBadge status={variation.status} size="sm" />
            </span>
          </span>
        ),
        sortValue: ({ variation }) => variation.number,
        footer: tr(m.approvedNet),
      },
      {
        key: 'description',
        header: tr(common.description),
        cell: ({ variation }) => (
          <span className="line-clamp-2 max-w-96 min-w-40" title={L(variation, 'description')}>
            {L(variation, 'description')}
          </span>
        ),
        hideBelow: 'sm',
      },
      {
        key: 'amount',
        header: tr(common.amountOmr),
        align: 'end',
        cell: ({ variation }) => <SignedAmount value={variation.amount} strong className={variation.status === 'rejected' ? 'text-ink-3 line-through' : undefined} />,
        sortValue: ({ variation }) => variation.amount,
        footer: (visible) => <SignedAmount value={variationTotals(visible.map((row) => row.variation)).approved} />,
      },
      {
        // The status with the day the manager decided, once there is a decision.
        key: 'status',
        header: tr(common.status),
        cell: ({ variation }) => (
          <span className="flex flex-col items-start gap-1">
            <VariationStatusBadge status={variation.status} size="sm" />
            {variation.decidedDate ? <span className="tabular text-xs whitespace-nowrap text-ink-2">{date(variation.decidedDate, 'short')}</span> : null}
          </span>
        ),
        sortValue: ({ variation }) => `${tr(variationStatusLabels[variation.status])} ${variation.decidedDate ?? variation.proposedDate}`,
        hideBelow: 'sm',
      },
      {
        key: 'completion',
        hideBelowWidth: 1024,
        header: tr(m.colCompletion),
        cell: ({ variation }) =>
          variation.status === 'approved' ? (
            <ProgressBar size="sm" value={variation.completionPct} label={formatPct(variation.completionPct)} className="min-w-20" />
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ variation }) => (variation.status === 'approved' ? variation.completionPct : null),
        hideBelow: 'md',
      },
      {
        key: 'valueDone',
        header: tr(m.colBillable),
        align: 'end',
        cell: (row) => (row.valueDone === undefined ? <span className="text-ink-3">—</span> : <SignedAmount value={row.valueDone} />),
        footer: (visible) => <SignedAmount value={sumBy(visible, (row) => row.valueDone ?? 0)} />,
        hideBelow: 'sm',
      },
      {
        key: 'actions',
        header: tr(common.actions),
        cell: ({ variation }) =>
          variation.status === 'proposed' && permissions.canApprove ? (
            <span className="flex items-center gap-1.5">
              <Button size="sm" variant="primary" icon={CircleCheck} onClick={() => setAction({ kind: 'approve', variation })} data-testid={`approve-${variation.number}`}>
                {tr(common.approve)}
              </Button>
              <Button size="sm" icon={CircleX} onClick={() => setAction({ kind: 'reject', variation })} data-testid={`reject-${variation.number}`}>
                {tr(common.reject)}
              </Button>
            </span>
          ) : variation.status === 'approved' && permissions.canPropose ? (
            <Button size="sm" icon={SlidersHorizontal} onClick={() => setAction({ kind: 'completion', variation })} data-testid={`completion-${variation.number}`}>
              {tr(m.setCompletion)}
            </Button>
          ) : (
            <span className="text-ink-3">—</span>
          ),
      },
    ],
    [tr, L, date, projectId, totals.approved, rows, permissions.canApprove, permissions.canPropose],
  );

  const actionVariation = live(action?.variation);

  return (
    <>
      <PageHeader
        title={tr(m.variationsTitle)}
        subtitle={tr(m.variationsSubtitle)}
        actions={
          permissions.canPropose ? (
            <Button variant="primary" icon={Plus} onClick={() => setFormOpen(true)} data-testid="propose-variation">
              {tr(m.proposeVariation)}
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <ProjectFilter projects={projects} value={projectId} onChange={setProject} />
          <SegmentedControl
            label={tr(m.statusFilter)}
            size="sm"
            value={filter}
            onChange={(next) => setParams({ status: next === 'all' ? null : next })}
            options={(['all', ...VARIATION_STATUSES] as const).map((value) => ({
              value,
              label: `${value === 'all' ? tr(m.filterAll) : tr(variationStatusLabels[value])} (${counts[value]})`,
              testId: `variation-filter-${value}`,
            }))}
          />
        </div>

        {counts.proposed > 0 && !permissions.canApprove ? <Alert tone="info">{tr(m.managerDecides)}</Alert> : null}

        {contracts.length > 0 ? (
          <Panel title={tr(m.contractValues)} subtitle={tr(m.contractValuesSubtitle)} padding="none">
            <DataTable
              bare
              dense
              caption={tr(m.contractValues)}
              columns={contractColumns}
              rows={contracts}
              rowKey={(summary) => summary.project.id}
              pageSize={0}
              {...(projectId ? {} : { onRowClick: (summary: ProjectSummary) => setProject(summary.project.id) })}
            />
          </Panel>
        ) : null}

        <Panel title={tr(m.variationsRegister)} subtitle={project ? L(project) : tr(m.allProjects)} padding="none">
          <DataTable
            bare
            dense
            caption={tr(m.variationsRegister)}
            columns={columns}
            rows={rows}
            rowKey={({ variation }) => variation.id}
            onRowClick={({ variation }) => setParams({ vo: variation.id })}
            search={{
              placeholder: tr(m.searchVariations),
              text: ({ variation, project: owner }) =>
                `${variation.number} ${variation.description_en} ${variation.description_ar} ${owner?.code ?? ''} ${owner?.name_en ?? ''} ${owner?.name_ar ?? ''}`,
            }}
            csv={{
              filename: 'variation-orders.csv',
              headers: [
                tr(m.colVariation),
                tr(m.csvProjectCode),
                tr(vocab.project),
                tr(common.description),
                tr(common.amountOmr),
                tr(common.status),
                tr(m.proposedOn),
                tr(m.proposedBy),
                tr(m.decidedOn),
                tr(m.decidedBy),
                tr(m.rejectionReason),
                tr(m.colCompletion),
                tr(m.colBillable),
              ],
              row: ({ variation, project: owner, valueDone: done }) => [
                variation.number,
                owner?.code ?? '',
                owner ? L(owner) : '',
                L(variation, 'description'),
                csvAmount(variation.amount),
                tr(variationStatusLabels[variation.status]),
                variation.proposedDate,
                userName(variation.proposedBy),
                variation.decidedDate ?? '',
                variation.decidedBy ? userName(variation.decidedBy) : '',
                reasonText(variation, 'rejectionReason', lang),
                variation.status === 'approved' ? variation.completionPct : '',
                done === undefined ? '' : csvAmount(done),
              ],
            }}
            empty={
              scoped.length === 0 ? (
                <EmptyState
                  icon={ArrowLeftRight}
                  title={tr(m.emptyVariations)}
                  description={tr(m.emptyVariationsBody)}
                  action={
                    permissions.canPropose ? (
                      <Button variant="primary" icon={Plus} onClick={() => setFormOpen(true)}>
                        {tr(m.proposeVariation)}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <EmptyState icon={ArrowLeftRight} title={tr(m.emptyVariationsFiltered)} description={tr(m.emptyIpcsFilteredBody)} />
              )
            }
          />
        </Panel>
      </div>

      <VariationFormModal open={formOpen} onClose={() => setFormOpen(false)} initialProjectId={projectId} />

      <VariationDrawer
        variation={selected ?? null}
        project={projectOf(selected)}
        valueDone={selected ? valueDone.get(selected.id) : undefined}
        permissions={permissions}
        onClose={() => setParams({ vo: null })}
        onApprove={(variation) => setAction({ kind: 'approve', variation })}
        onReject={(variation) => setAction({ kind: 'reject', variation })}
        onCompletion={(variation) => setAction({ kind: 'completion', variation })}
      />

      <ApproveVariationDialog variation={action?.kind === 'approve' ? actionVariation : null} project={projectOf(actionVariation)} onClose={() => setAction(null)} />
      <RejectVariationDialog variation={action?.kind === 'reject' ? actionVariation : null} onClose={() => setAction(null)} />
      <CompletionDialog variation={action?.kind === 'completion' ? actionVariation : null} project={projectOf(actionVariation)} onClose={() => setAction(null)} />
    </>
  );
}
