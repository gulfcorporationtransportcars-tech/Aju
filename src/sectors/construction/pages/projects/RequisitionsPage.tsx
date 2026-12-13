/**
 * Internal site material requisitions — the link between the warehouse and the sites. A register with
 * "Awaiting approval", "Awaiting issue" and "All" lists; the site engineer raises a request, the manager
 * approves or rejects it, the storekeeper issues it (stock is deducted and the cost posts to the project).
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Hourglass, PackageOpen, PackageX, Plus, Truck } from 'lucide-react';
import { daysBetween, monthKey, todayISO } from '@/core/date';
import { formatAmount } from '@/core/money';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  Money,
  PageHeader,
  SearchInput,
  Select,
  StatTile,
  Tabs,
  matchesSearch,
  type Column,
  type TabItem,
} from '@/core/ui';
import {
  requisitionEstimate,
  requisitionStatusLabels,
  useConstruction,
  vocab,
  type BoqItem,
  type Project,
  type Requisition,
  type RequisitionEstimate,
  type RequisitionStatus,
} from '@/sectors/construction/data';
import { RequisitionStatusBadge } from './components/bits';
import { RequisitionDrawer } from './components/RequisitionDrawer';
import { RequisitionFormModal } from './components/RequisitionFormModal';
import { useCounted, useDayCount, usePermissions, useUrlState, useUserName } from './hooks';
import { REQUISITION_STATUSES, awaitsIssue, isOpenRequisition, parseRequisitionTab, type RequisitionTab } from './lib';
import { m } from './messages';

interface Row {
  requisition: Requisition;
  project?: Project;
  item?: BoqItem;
  estimate: RequisitionEstimate;
  /** Value at current average cost: issued cost plus what is still to issue; `null` once rejected or cancelled. */
  value: number | null;
}

const isStatus = (value: string | null): value is RequisitionStatus => value !== null && (REQUISITION_STATUSES as readonly string[]).includes(value);

export default function RequisitionsPage() {
  const { tr, L, lang, date, money } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const userName = useUserName();
  const dayCount = useDayCount();
  const counted = useCounted();
  const permissions = usePermissions();
  const [params, setParams] = useUrlState();
  const [query, setQuery] = useState('');
  const [issueFor, setIssueFor] = useState<string | null>(null);
  useDocumentTitle(tr(m.requisitionsTitle));

  const today = todayISO();
  const defaultTab: RequisitionTab = permissions.canApprove ? 'approval' : permissions.role === 'storekeeper' ? 'issue' : 'all';
  const tab = parseRequisitionTab(params.get('tab')) ?? defaultTab;
  const projectParam = params.get('project');
  const projectFilter = data.projects.find((project) => project.id === projectParam || project.code === projectParam);
  const statusFilter = tab === 'all' && isStatus(params.get('status')) ? (params.get('status') as RequisitionStatus) : '';
  const creating = params.get('new') === '1' && permissions.canRequisition;

  // `?mr=` opens a requisition by id or by number (`requisition` and `id` are accepted for links from other screens).
  const selectedParam = params.get('mr') ?? params.get('requisition') ?? params.get('id');
  const selected = selectedParam ? data.requisitions.find((candidate) => candidate.id === selectedParam || candidate.number === selectedParam) : undefined;
  const openDetail = (requisition: Requisition) => setParams({ mr: requisition.id, requisition: null, id: null }, { push: true });
  const closeDetail = () => {
    setIssueFor(null);
    setParams({ mr: null, requisition: null, id: null });
  };

  const rows = useMemo<Row[]>(() => {
    const projects = new Map(data.projects.map((project) => [project.id, project]));
    const items = new Map(data.boqItems.map((item) => [item.id, item]));
    return data.requisitions.map((requisition) => {
      const estimate = requisitionEstimate(data, requisition);
      const dropped = requisition.status === 'rejected' || requisition.status === 'cancelled';
      return {
        requisition,
        project: projects.get(requisition.projectId),
        item: requisition.boqItemId ? items.get(requisition.boqItemId) : undefined,
        estimate,
        value: dropped ? null : estimate.totalCost,
      };
    });
  }, [data]);

  const scoped = useMemo(() => (projectFilter ? rows.filter((row) => row.requisition.projectId === projectFilter.id) : rows), [rows, projectFilter]);
  const awaitingApproval = scoped.filter((row) => row.requisition.status === 'submitted');
  const awaitingIssue = scoped.filter((row) => awaitsIssue(row.requisition));

  const kpis = useMemo(() => {
    const month = monthKey(today);
    let issuedThisMonth = 0;
    let issues = 0;
    for (const { requisition } of scoped) {
      for (const issue of requisition.issues) {
        if (monthKey(issue.date) !== month) continue;
        issuedThisMonth += issue.total;
        issues += 1;
      }
    }
    return {
      approvalValue: awaitingApproval.reduce((sum, row) => sum + row.estimate.totalCost, 0),
      issueValue: awaitingIssue.reduce((sum, row) => sum + row.estimate.estimatedCost, 0),
      issuedThisMonth,
      issues,
      short: scoped.filter((row) => isOpenRequisition(row.requisition) && !row.estimate.inStock).length,
    };
  }, [scoped, awaitingApproval, awaitingIssue, today]);

  const visible = useMemo(
    () =>
      (tab === 'approval' ? awaitingApproval : tab === 'issue' ? awaitingIssue : scoped)
        .filter((row) => !statusFilter || row.requisition.status === statusFilter)
        .filter(({ requisition, project, item }) =>
          matchesSearch(
            `${requisition.number} ${project?.code ?? ''} ${project?.name_ar ?? ''} ${project?.name_en ?? ''} ${item?.code ?? ''} ${requisition.lines
              .map((line) => `${line.skuCode} ${line.name_ar} ${line.name_en}`)
              .join(' ')} ${requisition.note ?? ''} ${requisition.note_en ?? ''}`,
            query,
          ),
        ),
    [tab, awaitingApproval, awaitingIssue, scoped, statusFilter, query],
  );
  const totals = useMemo(
    () => ({
      value: visible.reduce((sum, row) => sum + (row.value ?? 0), 0),
      issued: visible.reduce((sum, row) => sum + row.requisition.issuedCost, 0),
    }),
    [visible],
  );

  const tabs: TabItem<RequisitionTab>[] = [
    { id: 'approval', label: tr(m.tabAwaitingApproval), badge: awaitingApproval.length, icon: Hourglass },
    { id: 'issue', label: tr(m.tabAwaitingIssue), badge: awaitingIssue.length, icon: PackageOpen },
    { id: 'all', label: tr(m.tabAll), badge: scoped.length },
  ];

  const columns = useMemo<Column<Row>[]>(
    () => [
      {
        key: 'number',
        header: tr(m.requisitionNo),
        cell: ({ requisition }) => (
          <span className="flex max-w-40 flex-col">
            <span className="num self-start font-medium whitespace-nowrap text-accent-ink">{requisition.number}</span>
            <span className="tabular text-xs text-ink-2">{date(requisition.date, 'short')}</span>
            <span className="truncate text-xs text-ink-2" title={userName(requisition.requestedBy)}>
              {userName(requisition.requestedBy)}
            </span>
            {/* On a phone the status column is off-screen, so the status rides along with the number. */}
            <span className="mt-1 sm:hidden">
              <RequisitionStatusBadge status={requisition.status} size="sm" />
            </span>
          </span>
        ),
        sortValue: ({ requisition }) => requisition.number,
      },
      {
        key: 'project',
        header: tr(vocab.project),
        cell: ({ project }) =>
          project ? (
            <span className="flex max-w-44 min-w-32 flex-col">
              {permissions.canSeeProjects ? (
                <Link to={path(`projects/${project.id}`)} className="w-fit hover:text-accent-ink hover:underline">
                  {L(project)}
                </Link>
              ) : (
                <span>{L(project)}</span>
              )}
              <span className="num self-start text-xs text-ink-2">{project.code}</span>
            </span>
          ) : (
            '—'
          ),
        sortValue: ({ project }) => project?.code ?? null,
      },
      {
        key: 'item',
        hideBelowWidth: 1024,
        header: tr(vocab.boqItem),
        cell: ({ item }) =>
          item ? (
            <span className="flex max-w-36 min-w-20 flex-col">
              <span className="num self-start font-medium">{item.code}</span>
              <span className="truncate text-xs text-ink-2" title={L(item, 'description')}>
                {L(item, 'description')}
              </span>
            </span>
          ) : (
            <span className="text-ink-2">{tr(m.noBoqItem)}</span>
          ),
        sortValue: ({ item }) => item?.code ?? null,
        hideBelow: 'md',
      },
      {
        key: 'neededBy',
        header: tr(vocab.neededBy),
        cell: ({ requisition }) => {
          const late = isOpenRequisition(requisition) ? daysBetween(requisition.neededBy, today) : -1;
          return (
            <span className="flex flex-col items-start gap-1">
              <span className="tabular whitespace-nowrap">{date(requisition.neededBy, 'short')}</span>
              {late > 0 ? (
                <Badge tone="bad" size="sm">
                  {late === 1 ? tr(m.neededLateOne) : tr(m.neededLate, { days: dayCount(late) })}
                </Badge>
              ) : late === 0 ? (
                <Badge tone="warn" size="sm">
                  {tr(m.neededToday)}
                </Badge>
              ) : null}
            </span>
          );
        },
        sortValue: ({ requisition }) => requisition.neededBy,
      },
      {
        key: 'value',
        header: tr(m.valueAtAvgCost),
        align: 'end',
        cell: ({ requisition, value }) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            {value === null ? <span className="text-ink-3">—</span> : <Money value={value} plain />}
            <span className="text-xs whitespace-nowrap text-ink-2">{counted(requisition.lines.length, m.linesCountOne, m.linesCount)}</span>
          </span>
        ),
        sortValue: ({ value }) => value,
        footer: <Money value={totals.value} plain />,
      },
      ...(tab === 'approval'
        ? []
        : ([
            {
              key: 'issued',
              header: tr(vocab.issued),
              align: 'end',
              cell: ({ requisition }) => <Money value={requisition.issuedCost} plain />,
              sortValue: ({ requisition }) => requisition.issuedCost,
              footer: <Money value={totals.issued} plain />,
              hideBelow: 'md',
            },
          ] satisfies Column<Row>[])),
      {
        key: 'status',
        header: tr(common.status),
        // Status and, under it, the next step the signed-in role can take on the row.
        cell: ({ requisition, estimate }) => (
          <span className="flex flex-col items-start gap-1.5">
            <RequisitionStatusBadge status={requisition.status} size="sm" />
            {isOpenRequisition(requisition) && !estimate.inStock ? (
              <Badge tone="warn" icon={PackageX} size="sm">
                {tr(m.kpiShortOfStock)}
              </Badge>
            ) : null}
            {permissions.canApprove && requisition.status === 'submitted' ? (
              <Button size="sm" onClick={() => openDetail(requisition)}>
                {tr(m.review)}
              </Button>
            ) : permissions.canIssue && awaitsIssue(requisition) ? (
              <Button
                size="sm"
                icon={PackageOpen}
                onClick={() => {
                  setIssueFor(requisition.id);
                  openDetail(requisition);
                }}
              >
                {tr(m.issue)}
              </Button>
            ) : null}
          </span>
        ),
        sortValue: ({ requisition }) => REQUISITION_STATUSES.indexOf(requisition.status),
      },
    ],
    // `openDetail` only wraps the stable `setParams`, so it is not a dependency.
    [tr, L, date, path, userName, dayCount, counted, today, totals, tab, permissions.canApprove, permissions.canIssue, permissions.canSeeProjects],
  );

  const filtering = Boolean(query.trim() || statusFilter || projectFilter);
  const newButton = permissions.canRequisition ? (
    <Button variant="primary" icon={Plus} onClick={() => setParams({ new: '1' })}>
      {tr(m.newRequisition)}
    </Button>
  ) : undefined;

  const empty =
    rows.length === 0 ? (
      <EmptyState
        icon={ClipboardList}
        title={tr(m.noRequisitionsTitle)}
        description={permissions.canRequisition ? tr(m.noRequisitionsBody) : tr(m.noRequisitionsBodyReadOnly)}
        action={newButton}
      />
    ) : tab === 'approval' && awaitingApproval.length === 0 ? (
      <EmptyState icon={Hourglass} title={tr(m.nothingAwaitingApproval)} description={tr(m.nothingAwaitingApprovalBody)} />
    ) : tab === 'issue' && awaitingIssue.length === 0 ? (
      <EmptyState icon={PackageOpen} title={tr(m.nothingAwaitingIssue)} description={tr(m.nothingAwaitingIssueBody)} />
    ) : (
      <EmptyState
        icon={ClipboardList}
        title={tr(m.noRequisitionsMatch)}
        action={
          filtering ? (
            <Button
              size="sm"
              onClick={() => {
                setQuery('');
                setParams({ status: null, project: null });
              }}
            >
              {tr(m.showAllRequisitions)}
            </Button>
          ) : undefined
        }
      />
    );

  return (
    <>
      <PageHeader title={tr(m.requisitionsTitle)} subtitle={tr(m.requisitionsSubtitle)} actions={newButton} />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(m.kpiAwaitingApproval)}
            value={awaitingApproval.length}
            icon={Hourglass}
            tone={awaitingApproval.length > 0 ? 'warn' : 'neutral'}
            hint={awaitingApproval.length > 0 ? tr(m.kpiValueHint, { amount: money(kpis.approvalValue) }) : undefined}
            onClick={() => setParams({ tab: 'approval', status: null })}
          />
          <StatTile
            label={tr(m.kpiAwaitingIssue)}
            value={awaitingIssue.length}
            icon={PackageOpen}
            tone={awaitingIssue.length > 0 ? 'info' : 'neutral'}
            hint={awaitingIssue.length > 0 ? tr(m.kpiValueHint, { amount: money(kpis.issueValue) }) : undefined}
            onClick={() => setParams({ tab: 'issue', status: null })}
          />
          <StatTile label={tr(m.kpiIssuedThisMonth)} value={<Money value={kpis.issuedThisMonth} />} icon={Truck} hint={counted(kpis.issues, m.kpiIssuesHintOne, m.kpiIssuesHint)} />
          <StatTile
            label={tr(m.kpiShortOfStock)}
            value={kpis.short}
            icon={PackageX}
            tone={kpis.short > 0 ? 'warn' : 'good'}
            hint={kpis.short > 0 ? tr(m.kpiShortHint) : tr(m.kpiShortNone)}
          />
        </div>

        <Tabs label={tr(m.requisitionTabs)} tabs={tabs} value={tab} onChange={(next) => setParams({ tab: next, status: null })} />

        <DataTable
          key={tab}
          caption={tr(m.requisitionsTitle)}
          columns={columns}
          rows={visible}
          rowKey={(row) => row.requisition.id}
          onRowClick={(row) => openDetail(row.requisition)}
          initialSort={tab === 'all' ? { key: 'number', dir: 'desc' } : { key: 'neededBy', dir: 'asc' }}
          pageSize={20}
          empty={empty}
          toolbar={
            <>
              <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchRequisitions)} aria-label={tr(m.searchRequisitions)} className="w-full sm:w-72" />
              <Select
                className="w-full sm:w-64"
                aria-label={tr(m.filterProject)}
                value={projectFilter?.id ?? ''}
                onChange={(value) => setParams({ project: value || null })}
                options={[{ value: '', label: tr(m.allProjects) }, ...data.projects.map((project) => ({ value: project.id, label: `${project.code} ${L(project)}` }))]}
              />
              {tab === 'all' ? (
                <Select
                  className="w-full sm:w-52"
                  aria-label={tr(m.filterStatus)}
                  value={statusFilter}
                  onChange={(value) => setParams({ status: value || null })}
                  options={[{ value: '', label: tr(m.allStatuses) }, ...REQUISITION_STATUSES.map((value) => ({ value, label: tr(requisitionStatusLabels[value]) }))]}
                />
              ) : null}
            </>
          }
          csv={{
            filename: `${tr(m.requisitionsCsv)}-${lang}.csv`,
            headers: [
              tr(m.requisitionNo),
              tr(m.requestedOn),
              tr(m.projectCode),
              tr(vocab.project),
              tr(vocab.boqItem),
              tr(m.requestedBy),
              tr(vocab.neededBy),
              tr(m.lines),
              tr(common.status),
              tr(m.valueAtAvgCost),
              tr(m.issuedToDate),
            ],
            row: ({ requisition, project, item, value }) => [
              requisition.number,
              requisition.date,
              project?.code ?? '',
              project ? L(project) : '',
              item?.code ?? '',
              userName(requisition.requestedBy),
              requisition.neededBy,
              requisition.lines.length,
              tr(requisitionStatusLabels[requisition.status]),
              value === null ? '' : formatAmount(value, { grouping: false }),
              formatAmount(requisition.issuedCost, { grouping: false }),
            ],
          }}
        />
      </div>

      {creating ? (
        <RequisitionFormModal
          open
          onClose={() => setParams({ new: null })}
          defaultProjectId={projectFilter?.id}
          onCreated={(requisition) => setParams({ new: null, mr: requisition.id, tab: 'all' })}
        />
      ) : null}
      {selected ? <RequisitionDrawer key={selected.id} requisitionId={selected.id} onClose={closeDetail} startIssuing={issueFor === selected.id} /> : null}
    </>
  );
}
