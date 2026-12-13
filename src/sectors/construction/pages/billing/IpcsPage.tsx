/**
 * Interim payment certificates — `ipcs` (honours `?project=`, `?status=` and `?new=1`).
 * The register of every certificate with its deductions, receivable, receipts and balance; the position of the
 * selected project with its client; and the entry to a new certificate.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BadgeCheck, FilePlus2, HandCoins, Hourglass, Milestone, PencilRuler } from 'lucide-react';
import { daysBetween, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Button, DataTable, EmptyState, Money, PageHeader, Panel, SegmentedControl, StatTile, type Column } from '@/core/ui';
import { ipcStatusLabels, isCertified, projectSummary, useConstruction, vocab } from '@/sectors/construction/data';
import { IpcStatusBadge, OverdueBadge, ProjectFilter } from './components/bits';
import { NewIpcModal } from './components/NewIpcModal';
import { ProjectPosition } from './components/ProjectPosition';
import { useDayCount, usePermissions, useProjectFilter, useUrlState } from './hooks';
import {
  IPC_LIST_FILTERS,
  csvAmount,
  ipcRegisterRows,
  ipcRegisterTotals,
  isBillable,
  matchesIpcFilter,
  parseIpcListFilter,
  type IpcListFilter,
  type IpcRegisterRow,
} from './lib';
import { m } from './messages';

const FILTER_LABEL = { all: m.filterAll, open: m.filterOpen, unpaid: m.filterUnpaid, paid: m.filterPaid } as const;

export default function IpcsPage() {
  const { tr, L, date, money, amount } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const dayCount = useDayCount();
  const data = useConstruction();
  const { canBill } = usePermissions();
  const { projects, project, projectId, setProject } = useProjectFilter();
  const [params, setParams] = useUrlState();
  const filter = parseIpcListFilter(params.get('status'));
  const today = todayISO();
  useDocumentTitle(tr(m.ipcsTitle));

  const [newOpen, setNewOpen] = useState(false);
  // `?new=1` (a link from the project file) opens the dialog once, then leaves the address clean.
  const wantsNew = params.get('new') === '1';
  useEffect(() => {
    if (!wantsNew) return;
    if (canBill) setNewOpen(true);
    setParams({ new: null });
  }, [wantsNew, canBill, setParams]);

  const rows = useMemo(() => ipcRegisterRows(data, projectId, today), [data, projectId, today]);
  const shown = useMemo(() => rows.filter((row) => matchesIpcFilter(row, filter)), [rows, filter]);
  const scope = useMemo(() => ipcRegisterTotals(rows), [rows]);
  const totals = useMemo(() => ipcRegisterTotals(shown), [shown]);
  const uncertified = useMemo(() => {
    let total = 0;
    for (const candidate of data.projects) {
      if ((projectId && candidate.id !== projectId) || !isBillable(candidate)) continue;
      total += Math.max(0, projectSummary(data, candidate, today)?.uncertifiedWork ?? 0);
    }
    return total;
  }, [data, projectId, today]);

  const counts = useMemo(() => {
    const result: Record<IpcListFilter, number> = { all: rows.length, open: 0, unpaid: 0, paid: 0 };
    for (const row of rows) {
      for (const key of ['open', 'unpaid', 'paid'] as const) if (matchesIpcFilter(row, key)) result[key] += 1;
    }
    return result;
  }, [rows]);

  const columns = useMemo<Column<IpcRegisterRow>[]>(() => {
    const provisional = (row: IpcRegisterRow) => (isCertified(row.ipc) ? undefined : 'text-ink-2');
    return [
      {
        // The certificate, the period it covers and — when every project is listed — the project it belongs to.
        key: 'number',
        header: tr(m.colCertificate),
        cell: ({ ipc, project: owner }) => (
          <span className="flex flex-col items-start gap-0.5">
            <Link to={path(`ipcs/${ipc.id}`)} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
              {ipc.number}
            </Link>
            {projectId ? null : (
              <span className="max-w-40 truncate text-xs text-ink" title={L(owner)}>
                {L(owner)}
              </span>
            )}
            <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.periodTo, { date: date(ipc.periodEnd, 'short') })}</span>
            {/* On a phone the status column is off-screen, so the status rides along with the number. */}
            <span className="mt-0.5 sm:hidden">
              <IpcStatusBadge status={ipc.status} size="sm" />
            </span>
          </span>
        ),
        sortValue: ({ ipc }) => ipc.number,
        footer: tr(m.certifiedTotal),
      },
      {
        key: 'gross',
        header: tr(m.colGross),
        align: 'end',
        cell: (row) => <Money value={row.ipc.thisGross} plain className={provisional(row)} />,
        sortValue: ({ ipc }) => ipc.thisGross,
        footer: (visible) => <Money value={ipcRegisterTotals(visible).thisGross} plain />,
        hideBelow: 'sm',
      },
      {
        key: 'advance',
        hideBelowWidth: 1024,
        header: tr(m.colAdvance),
        align: 'end',
        cell: (row) => <Money value={row.ipc.advanceRecovery} plain className="text-ink-2" />,
        footer: (visible) => <Money value={ipcRegisterTotals(visible).advanceRecovery} plain />,
        hideBelow: 'md',
      },
      {
        key: 'retention',
        header: tr(m.colRetention),
        align: 'end',
        cell: (row) => <Money value={row.ipc.retention} plain className="text-ink-2" />,
        footer: (visible) => <Money value={ipcRegisterTotals(visible).retention} plain />,
        hideBelow: 'md',
      },
      {
        key: 'net',
        header: tr(m.colNet),
        align: 'end',
        cell: (row) => <Money value={row.ipc.netCertified} plain className={provisional(row)} />,
        footer: (visible) => <Money value={ipcRegisterTotals(visible).netCertified} plain />,
        hideBelow: 'sm',
      },
      {
        // Net certified plus VAT; the VAT rides underneath so the register fits a laptop screen.
        key: 'receivable',
        header: tr(m.colReceivable),
        align: 'end',
        cell: (row) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={row.ipc.totalReceivable} plain strong className={provisional(row)} />
            {row.ipc.vat > 0 ? <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.inclVat, { amount: amount(row.ipc.vat) })}</span> : null}
          </span>
        ),
        sortValue: ({ ipc }) => ipc.totalReceivable,
        footer: (visible) => {
          const sums = ipcRegisterTotals(visible);
          return (
            <span className="flex flex-col ltr:items-end rtl:items-start">
              <Money value={sums.totalReceivable} plain />
              {sums.vat > 0 ? <span className="text-xs font-normal whitespace-nowrap text-ink-2">{tr(m.inclVat, { amount: amount(sums.vat) })}</span> : null}
            </span>
          );
        },
      },
      {
        key: 'received',
        header: tr(m.colReceived),
        align: 'end',
        cell: ({ ipc }) => (isCertified(ipc) ? <Money value={ipc.paidAmount} plain /> : <span className="text-ink-3">—</span>),
        footer: (visible) => <Money value={ipcRegisterTotals(visible).received} plain />,
        hideBelow: 'sm',
      },
      {
        key: 'balance',
        header: tr(m.colBalance),
        align: 'end',
        cell: ({ ipc, balance }) =>
          isCertified(ipc) ? <Money value={balance} plain strong={balance > 0} className={balance > 0 ? undefined : 'text-ink-2'} /> : <span className="text-ink-3">—</span>,
        sortValue: ({ balance }) => balance,
        footer: (visible) => <Money value={ipcRegisterTotals(visible).balance} plain />,
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ ipc, balance, overdue }) => (
          <span className="flex flex-col items-start gap-1">
            <IpcStatusBadge status={ipc.status} size="sm" />
            {overdue && ipc.dueDate ? (
              <OverdueBadge days={dayCount(daysBetween(ipc.dueDate, today))} size="sm" />
            ) : balance > 0 && ipc.dueDate ? (
              <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.dueOn, { date: date(ipc.dueDate, 'short') })}</span>
            ) : !isCertified(ipc) ? (
              <span className="max-w-36 text-xs text-ink-2">{tr(m.provisional)}</span>
            ) : null}
          </span>
        ),
        sortValue: ({ ipc }) => tr(ipcStatusLabels[ipc.status]),
        hideBelow: 'sm',
      },
    ];
  }, [tr, L, date, amount, path, projectId, totals, dayCount, today]);

  const openNew = () => setNewOpen(true);

  return (
    <>
      <PageHeader
        title={tr(m.ipcsTitle)}
        subtitle={tr(m.ipcsSubtitle)}
        actions={
          canBill ? (
            <Button variant="primary" icon={FilePlus2} onClick={openNew} data-testid="new-ipc">
              {tr(m.newIpc)}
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
            options={IPC_LIST_FILTERS.map((value) => ({
              value,
              label: `${tr(FILTER_LABEL[value])} (${counts[value]})`,
              testId: `ipc-filter-${value}`,
            }))}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label={tr(m.kpiCertified)}
            value={<Money value={scope.thisGross} />}
            hint={tr(m.kpiCertifiedHint, { n: scope.certifiedCount })}
            icon={BadgeCheck}
          />
          <StatTile
            label={tr(m.kpiReceived)}
            value={<Money value={scope.received} />}
            hint={tr(m.kpiReceivedHint, { total: money(scope.totalReceivable) })}
            icon={HandCoins}
          />
          <StatTile
            label={tr(m.kpiOutstanding)}
            value={<Money value={scope.balance} />}
            hint={scope.overdue > 0 ? tr(m.kpiOverdue, { amount: money(scope.overdue) }) : tr(m.kpiNothingOverdue)}
            icon={scope.overdue > 0 ? undefined : Hourglass}
            {...(scope.overdue > 0 ? { tone: 'bad' as const } : {})}
            onClick={() => setParams({ status: 'unpaid' })}
          />
          <StatTile
            label={tr(m.kpiUncertified)}
            value={<Money value={uncertified} />}
            hint={uncertified > 0 ? tr(m.kpiUncertifiedHint) : tr(m.kpiUncertifiedNone)}
            icon={PencilRuler}
            {...(canBill && uncertified > 0 ? { onClick: openNew } : {})}
          />
        </div>

        {project ? <ProjectPosition project={project} canBill={canBill} onDraft={openNew} /> : null}

        <Panel title={tr(m.register)} subtitle={project ? L(project) : tr(m.allProjects)} padding="none">
          <DataTable
            bare
            dense
            caption={tr(m.register)}
            columns={columns}
            rows={shown}
            rowKey={({ ipc }) => ipc.id}
            onRowClick={({ ipc }) => navigate(path(`ipcs/${ipc.id}`))}
            search={{
              placeholder: tr(m.searchIpcs),
              text: ({ ipc, project: owner }) => `${ipc.number} ${owner.code} ${owner.name_en} ${owner.name_ar} ${owner.clientName_en} ${owner.clientName_ar}`,
            }}
            csv={{
              filename: 'payment-certificates.csv',
              headers: [
                tr(m.colCertificate),
                tr(m.csvProjectCode),
                tr(vocab.project),
                tr(vocab.periodEnd),
                tr(common.status),
                tr(m.csvCertifiedOn),
                tr(common.dueDate),
                tr(vocab.thisGross),
                tr(vocab.advanceRecovery),
                tr(vocab.retention),
                tr(vocab.netCertified),
                tr(common.vat),
                tr(vocab.totalReceivable),
                tr(m.colReceived),
                tr(m.colBalance),
              ],
              row: ({ ipc, project: owner, balance }) => [
                ipc.number,
                owner.code,
                L(owner),
                ipc.periodEnd,
                tr(ipcStatusLabels[ipc.status]),
                ipc.certifiedDate ?? '',
                ipc.dueDate ?? '',
                csvAmount(ipc.thisGross),
                csvAmount(ipc.advanceRecovery),
                csvAmount(ipc.retention),
                csvAmount(ipc.netCertified),
                csvAmount(ipc.vat),
                csvAmount(ipc.totalReceivable),
                csvAmount(ipc.paidAmount),
                csvAmount(balance),
              ],
            }}
            empty={
              rows.length === 0 ? (
                <EmptyState
                  icon={Milestone}
                  title={tr(m.emptyIpcs)}
                  description={tr(m.emptyIpcsBody)}
                  action={
                    canBill ? (
                      <Button variant="primary" icon={FilePlus2} onClick={openNew}>
                        {tr(m.newIpc)}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <EmptyState icon={Milestone} title={tr(m.emptyIpcsFiltered)} description={tr(m.emptyIpcsFilteredBody)} />
              )
            }
          />
        </Panel>
      </div>

      <NewIpcModal open={newOpen} onClose={() => setNewOpen(false)} initialProjectId={projectId} />
    </>
  );
}
