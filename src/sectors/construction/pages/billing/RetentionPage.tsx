/**
 * Retention ledger — `retention` (honours `?project=`).
 * Group totals of the retention clients hold, the position of every project with its next release, the full
 * ledger of each project (per certificate, releases, balance, scheduled releases and the release action), and
 * the retention the company itself holds from subcontractors.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, FileText, Hammer, Handshake, Lock, LockOpen, Vault, Wallet, type LucideIcon } from 'lucide-react';
import { daysBetween, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import {
  Badge,
  DataTable,
  EmptyState,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  StatTile,
  type Column,
  type Tone,
} from '@/core/ui';
import {
  retentionLedger,
  retentionOverview,
  retentionReleaseLabels,
  subcontractStatusLabels,
  useConstruction,
  vocab,
  type RetentionLedger,
  type RetentionOverview,
  type SubcontractStatus,
} from '@/sectors/construction/data';
import { Pct, ProjectCell, ProjectFilter, ReleaseStageBadge } from './components/bits';
import { RetentionLedgerPanel } from './components/RetentionLedgerPanel';
import { useDayCount, usePermissions, useProjectFilter } from './hooks';
import { csvAmount } from './lib';
import { m } from './messages';

type SubRow = RetentionOverview['subcontracts'][number];

const SUB_STATUS_TONE: Record<SubcontractStatus, Tone> = { issued: 'info', in_progress: 'accent', completed: 'good', closed: 'neutral' };
const SUB_STATUS_ICON: Record<SubcontractStatus, LucideIcon> = { issued: FileText, in_progress: Hammer, completed: CircleCheck, closed: Lock };

export default function RetentionPage() {
  const { tr, L, date, money } = useI18n();
  const { path } = useWorkspace();
  const dayCount = useDayCount();
  const data = useConstruction();
  const { canBill } = usePermissions();
  const { projects, project, projectId, setProject } = useProjectFilter();
  const today = todayISO();
  useDocumentTitle(tr(m.retentionTitle));

  const overview = useMemo(() => retentionOverview(data, today), [data, today]);
  /** Ledgers on screen: the selected project's (even when it holds nothing), otherwise every project's. */
  const ledgers = useMemo<RetentionLedger[]>(() => {
    if (!project) return overview.projects;
    const ledger = overview.projects.find((candidate) => candidate.project.id === project.id) ?? retentionLedger(data, project, today);
    return ledger ? [ledger] : [];
  }, [overview.projects, project, data, today]);
  const subcontracts = useMemo(
    () => (projectId ? overview.subcontracts.filter((row) => row.summary.order.projectId === projectId) : overview.subcontracts),
    [overview.subcontracts, projectId],
  );

  const scope = useMemo(() => {
    const totals = { held: 0, released: 0, balance: 0, due: 0, subBalance: 0, subHeld: 0, subReleased: 0 };
    for (const ledger of ledgers) {
      totals.held += ledger.held;
      totals.released += ledger.released;
      totals.balance += ledger.balance;
      for (const row of ledger.schedule) if (row.status === 'due') totals.due += row.amount;
    }
    for (const row of subcontracts) {
      totals.subHeld += row.held;
      totals.subReleased += row.released;
      totals.subBalance += row.balance;
    }
    return totals;
  }, [ledgers, subcontracts]);

  const projectColumns: Column<RetentionLedger>[] = [
    {
      key: 'project',
      header: tr(vocab.project),
      cell: (ledger) => <ProjectCell project={ledger.project} />,
      sortValue: (ledger) => ledger.project.code,
      footer: tr(common.total),
    },
    {
      key: 'terms',
      header: tr(m.colRetentionTerms),
      cell: (ledger) => (
        <span className="flex flex-col">
          <Pct value={ledger.retentionPct} className="self-start" />
          <span className="text-xs whitespace-nowrap text-ink-2">
            {ledger.capAmount !== undefined ? tr(m.capShort, { amount: money(ledger.capAmount) }) : tr(m.retentionNoCap)}
          </span>
        </span>
      ),
      hideBelow: 'md',
    },
    {
      key: 'held',
      header: tr(m.colHeld),
      align: 'end',
      cell: (ledger) => <Money value={ledger.held} plain />,
      sortValue: (ledger) => ledger.held,
      footer: <Money value={overview.totals.held} plain />,
    },
    {
      key: 'released',
      header: tr(m.colReleased),
      align: 'end',
      cell: (ledger) => <Money value={ledger.released} plain />,
      sortValue: (ledger) => ledger.released,
      footer: <Money value={overview.totals.released} plain />,
      hideBelow: 'sm',
    },
    {
      key: 'balance',
      header: tr(m.colBalanceHeld),
      align: 'end',
      cell: (ledger) => <Money value={ledger.balance} plain strong />,
      sortValue: (ledger) => ledger.balance,
      footer: <Money value={overview.totals.balance} plain />,
    },
    {
      key: 'next',
      header: tr(m.colNextRelease),
      cell: (ledger) => {
        const next = ledger.nextRelease;
        if (!next) return <span className="text-ink-2">{tr(ledger.held > 0 ? m.allReleased : m.nothingHeld)}</span>;
        const away = next.dueDate ? daysBetween(today, next.dueDate) : null;
        return (
          <span className="flex flex-col items-start gap-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Money value={next.amount} plain strong />
              <ReleaseStageBadge stage={next.status} size="sm" />
            </span>
            <span className="text-xs text-ink-2">
              {tr(retentionReleaseLabels[next.kind])}
              {next.dueDate ? (
                <>
                  {' '}
                  <span className="tabular whitespace-nowrap">{date(next.dueDate, 'short')}</span>
                  {next.status === 'scheduled' && away !== null ? <span className="ms-1.5 whitespace-nowrap">({tr(m.inDaysInline, { days: dayCount(away) })})</span> : null}
                </>
              ) : null}
            </span>
          </span>
        );
      },
      sortValue: (ledger) => ledger.nextRelease?.dueDate ?? null,
    },
  ];

  const subColumns: Column<SubRow>[] = [
    {
      key: 'order',
      header: tr(m.colWorkOrder),
      cell: ({ summary }) => (
        <span className="flex flex-col items-start">
          <Link to={path(`subcontracts?project=${encodeURIComponent(summary.order.projectId)}`)} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
            {summary.order.number}
          </Link>
          <span className="max-w-40 truncate text-xs text-ink-2" title={L(summary.order, 'scope')}>
            {L(summary.order, 'scope')}
          </span>
        </span>
      ),
      sortValue: ({ summary }) => summary.order.number,
      footer: tr(common.total),
    },
    {
      key: 'subcontractor',
      header: tr(vocab.subcontractor),
      cell: ({ summary }) => <span className="block max-w-48 min-w-32">{summary.subcontractor ? L(summary.subcontractor) : '—'}</span>,
      sortValue: ({ summary }) => (summary.subcontractor ? L(summary.subcontractor) : null),
    },
    ...(projectId
      ? []
      : ([
          {
            key: 'project',
            header: tr(vocab.project),
            cell: ({ summary }) =>
              summary.project ? (
                <span className="flex max-w-40 flex-col">
                  <span className="truncate" title={L(summary.project)}>
                    {L(summary.project)}
                  </span>
                  <span className="num self-start text-xs text-ink-2">{summary.project.code}</span>
                </span>
              ) : (
                '—'
              ),
            sortValue: ({ summary }) => summary.project?.code ?? null,
            hideBelow: 'lg',
          },
        ] satisfies Column<SubRow>[])),
    {
      key: 'certified',
      header: tr(m.colCertified),
      align: 'end',
      cell: ({ summary }) => <Money value={summary.certified} plain className="text-ink-2" />,
      sortValue: ({ summary }) => summary.certified,
      hideBelow: 'md',
    },
    {
      key: 'rate',
      header: tr(m.colRate),
      align: 'end',
      cell: ({ summary }) => <Pct value={summary.order.retentionPct} />,
      hideBelow: 'sm',
    },
    {
      key: 'held',
      header: tr(m.colHeld),
      align: 'end',
      cell: ({ held }) => <Money value={held} plain />,
      sortValue: ({ held }) => held,
      footer: <Money value={scope.subHeld} plain />,
    },
    {
      key: 'released',
      header: tr(m.colPaidBack),
      align: 'end',
      cell: ({ released }) => <Money value={released} plain />,
      sortValue: ({ released }) => released,
      footer: <Money value={scope.subReleased} plain />,
      hideBelow: 'sm',
    },
    {
      key: 'balance',
      header: tr(m.colBalanceHeld),
      align: 'end',
      cell: ({ balance }) => <Money value={balance} plain strong />,
      sortValue: ({ balance }) => balance,
      footer: <Money value={scope.subBalance} plain />,
    },
    {
      key: 'status',
      header: tr(common.status),
      cell: ({ summary }) => (
        <Badge tone={SUB_STATUS_TONE[summary.order.status]} icon={SUB_STATUS_ICON[summary.order.status]} size="sm">
          {tr(subcontractStatusLabels[summary.order.status])}
        </Badge>
      ),
      sortValue: ({ summary }) => tr(subcontractStatusLabels[summary.order.status]),
      hideBelow: 'sm',
    },
  ];

  return (
    <>
      <PageHeader title={tr(m.retentionTitle)} subtitle={tr(m.retentionSubtitle)} />

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <ProjectFilter projects={projects} value={projectId} onChange={setProject} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile label={tr(m.tileHeld)} value={<Money value={scope.held} />} hint={tr(m.tileHeldHint)} icon={Vault} />
          <StatTile label={tr(m.tileReleased)} value={<Money value={scope.released} />} icon={LockOpen} />
          <StatTile
            label={tr(m.tileBalance)}
            value={<Money value={scope.balance} />}
            hint={scope.due > 0 ? tr(m.tileBalanceDue, { amount: money(scope.due) }) : tr(m.tileBalanceNoneDue)}
            icon={scope.due > 0 ? undefined : Wallet}
            {...(scope.due > 0 ? { tone: 'warn' as const } : {})}
          />
          <StatTile label={tr(m.tileSub)} value={<Money value={scope.subBalance} />} hint={tr(m.tileSubHint)} icon={Handshake} />
        </div>

        <Panel title={tr(m.byProject)} subtitle={tr(m.byProjectSubtitle)} padding="none">
          <DataTable
            bare
            dense
            caption={tr(m.byProject)}
            columns={projectColumns}
            rows={overview.projects}
            rowKey={(ledger) => ledger.project.id}
            pageSize={0}
            onRowClick={(ledger) => setProject(ledger.project.id === projectId ? null : ledger.project.id)}
            rowClassName={(ledger) => (ledger.project.id === projectId ? 'bg-accent-soft' : undefined)}
            csv={{
              filename: 'retention-ledger.csv',
              headers: [
                tr(m.csvProjectCode),
                tr(vocab.project),
                tr(m.csvRetentionPct),
                tr(m.csvCap),
                tr(m.colHeld),
                tr(m.colReleased),
                tr(m.colBalanceHeld),
                tr(m.csvPracticalCompletion),
                tr(m.csvDlpEnd),
                tr(m.colNextRelease),
                tr(m.csvNextReleaseDate),
                tr(m.csvNextReleaseAmount),
              ],
              row: (ledger) => [
                ledger.project.code,
                L(ledger.project),
                ledger.retentionPct,
                ledger.capAmount !== undefined ? csvAmount(ledger.capAmount) : '',
                csvAmount(ledger.held),
                csvAmount(ledger.released),
                csvAmount(ledger.balance),
                ledger.practicalCompletionDate ?? '',
                ledger.dlpEndDate ?? '',
                ledger.nextRelease ? tr(retentionReleaseLabels[ledger.nextRelease.kind]) : '',
                ledger.nextRelease?.dueDate ?? '',
                ledger.nextRelease ? csvAmount(ledger.nextRelease.amount) : '',
              ],
            }}
            empty={<EmptyState icon={Vault} title={tr(m.nothingHeld)} description={tr(m.noRetentionRowsBody)} />}
          />
        </Panel>

        {ledgers.map((ledger) => (
          <RetentionLedgerPanel key={ledger.project.id} ledger={ledger} canRelease={canBill} />
        ))}

        <Panel
          title={tr(m.subRetention)}
          subtitle={tr(m.subRetentionSubtitle)}
          padding="none"
          actions={
            <LinkButton to={path(projectId ? `subcontracts?project=${encodeURIComponent(projectId)}` : 'subcontracts')} size="sm" icon={Handshake}>
              {tr(m.openSubcontracts)}
            </LinkButton>
          }
        >
          <DataTable
            bare
            dense
            caption={tr(m.subRetention)}
            columns={subColumns}
            rows={subcontracts}
            rowKey={({ summary }) => summary.order.id}
            pageSize={10}
            search={{
              placeholder: tr(m.searchSub),
              text: ({ summary }) =>
                `${summary.order.number} ${summary.subcontractor?.name_en ?? ''} ${summary.subcontractor?.name_ar ?? ''} ${summary.project?.code ?? ''} ${summary.project?.name_en ?? ''} ${summary.project?.name_ar ?? ''} ${summary.order.scope_en} ${summary.order.scope_ar}`,
            }}
            csv={{
              filename: 'subcontractor-retention.csv',
              headers: [
                tr(m.colWorkOrder),
                tr(vocab.subcontractor),
                tr(m.csvProjectCode),
                tr(vocab.project),
                tr(m.colOrderValue),
                tr(m.colCertified),
                tr(m.csvRetentionPct),
                tr(m.colHeld),
                tr(m.colPaidBack),
                tr(m.colBalanceHeld),
                tr(common.status),
              ],
              row: ({ summary, held, released, balance }) => [
                summary.order.number,
                summary.subcontractor ? L(summary.subcontractor) : '',
                summary.project?.code ?? '',
                summary.project ? L(summary.project) : '',
                csvAmount(summary.value),
                csvAmount(summary.certified),
                summary.order.retentionPct,
                csvAmount(held),
                csvAmount(released),
                csvAmount(balance),
                tr(subcontractStatusLabels[summary.order.status]),
              ],
            }}
            empty={<EmptyState icon={Handshake} title={tr(m.noSubRetention)} />}
          />
        </Panel>
      </div>
    </>
  );
}
