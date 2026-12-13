/** The job-card table shared by the workshop register and the vehicle file: open jobs first, then history. */
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, FolderOpen, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Badge, DataTable, DropdownMenu, IconButton, Money, type Column } from '@/core/ui';
import { MAINTENANCE_STATUS_TONE, maintenanceStatus, maintenanceType, terms } from '@/sectors/logistics/data';
import { csvMoney, type JobRow } from '../lib';
import { m } from '../messages';
import { MaintenanceStatusBadge, MaintenanceTypeBadge, Plate, STACK_END } from './bits';
import { useDaysOpenText, type JobActions } from './JobActions';

export interface JobsTableProps {
  rows: readonly JobRow[];
  actions: JobActions;
  canManage: boolean;
  /** Show the vehicle column (the workshop register); the vehicle file leaves it out. */
  showVehicle?: boolean;
  /** Filters shown beside the search box. */
  toolbar?: ReactNode;
  empty?: ReactNode;
  /** Name of the CSV file, without extension. */
  csvName: string;
  /** Rendered inside a `Panel padding="none"`. */
  bare?: boolean;
  pageSize?: number;
}

/** Net spend of the completed jobs among `rows` (open jobs carry estimates, not spend). */
function spent(rows: readonly JobRow[], pick: (job: JobRow['job']) => number): number {
  return rows.reduce((sum, row) => sum + (row.job.status === 'completed' ? pick(row.job) : 0), 0);
}

export function JobsTable({ rows, actions, canManage, showVehicle = false, toolbar, empty, csvName, bare, pageSize = 15 }: JobsTableProps) {
  const { tr, L, num, date, money } = useI18n();
  const { path } = useWorkspace();
  const daysOpen = useDaysOpenText();
  const { complete, edit, cancel, view } = actions;

  const columns = useMemo<Column<JobRow>[]>(() => {
    const list: Column<JobRow>[] = [
      {
        key: 'number',
        header: tr(m.colJob),
        cell: ({ job }) => (
          <span className="flex flex-col items-start gap-1 whitespace-nowrap">
            <span className="num font-medium text-accent-ink">{job.number}</span>
            <MaintenanceTypeBadge type={job.type} size="sm" />
          </span>
        ),
        sortValue: ({ job }) => job.number,
      },
    ];
    if (showVehicle) {
      list.push({
        key: 'vehicle',
        header: tr(m.colJobVehicle),
        cell: ({ vehicle }) =>
          vehicle ? (
            <span className="flex flex-col whitespace-nowrap">
              <Link to={path(`fleet/${vehicle.id}?tab=workshop`)} className="w-fit rounded-sm font-medium text-accent-ink hover:underline">
                <Plate vehicle={vehicle} />
              </Link>
              <span className="num text-[13px] text-ink-2">{vehicle.code}</span>
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ vehicle }) => vehicle?.code ?? '',
      });
    }
    list.push(
      {
        key: 'date',
        header: tr(m.colJobDate),
        cell: ({ job }) => (
          <span className="flex flex-col items-start gap-1 whitespace-nowrap">
            <span className="tabular">{date(job.completedDate ?? job.date)}</span>
            {job.status === 'open' ? (
              <Badge tone={MAINTENANCE_STATUS_TONE.open} size="sm">
                {daysOpen(job)}
              </Badge>
            ) : (
              <MaintenanceStatusBadge status={job.status} size="sm" />
            )}
          </span>
        ),
        sortValue: ({ job }) => job.completedDate ?? job.date,
      },
      {
        key: 'work',
        header: tr(m.colJobWork),
        cell: ({ job }) => (
          <span className="flex max-w-56 min-w-40 flex-col">
            <span className="line-clamp-2" title={L(job, 'description')}>
              {L(job, 'description')}
            </span>
            {L(job, 'vendor') ? (
              <span className="truncate text-[13px] text-ink-2" title={L(job, 'vendor')}>
                {L(job, 'vendor')}
              </span>
            ) : null}
          </span>
        ),
        sortValue: ({ job }) => L(job, 'description'),
      },
      {
        key: 'odometer',
        header: tr(terms.odometer),
        align: 'end',
        hideBelow: 'lg',
        cell: ({ job }) => <span className="whitespace-nowrap">{tr(m.kmValue, { n: num(job.odometerKm, job.odometerKm % 1 ? 1 : 0) })}</span>,
        sortValue: ({ job }) => job.odometerKm,
      },
      {
        key: 'labour',
        header: tr(m.colLabour),
        align: 'end',
        cell: ({ job }) => <Money value={job.labourCost} plain />,
        sortValue: ({ job }) => job.labourCost,
        footer: (shown) => <Money value={spent(shown, (job) => job.labourCost)} plain />,
      },
      {
        key: 'parts',
        header: tr(m.colParts),
        align: 'end',
        cell: ({ job }) => <Money value={job.partsCost} plain />,
        sortValue: ({ job }) => job.partsCost,
        footer: (shown) => <Money value={spent(shown, (job) => job.partsCost)} plain />,
      },
      {
        key: 'total',
        header: tr(m.colJobTotal),
        align: 'end',
        cell: ({ job, total }) =>
          job.status === 'open' ? (
            <span className={STACK_END}>
              <Money value={total} plain strong />
              <span className="text-[13px] text-ink-2">{tr(m.jobEstimateCaption)}</span>
            </span>
          ) : (
            <Money value={total} plain strong />
          ),
        sortValue: ({ total }) => total,
        // What was spent: completed jobs. An open job's figures are an estimate and are said apart, not added in.
        footer: (shown) => {
          const estimates = shown.reduce((sum, row) => sum + (row.job.status === 'open' ? row.total : 0), 0);
          return (
            <span className={STACK_END}>
              <Money value={spent(shown, (job) => job.labourCost + job.partsCost)} plain />
              {estimates > 0 ? (
                <span className="max-w-36 text-xs font-normal whitespace-normal text-ink-2 ltr:text-end rtl:text-start">{tr(m.openEstimatesNote, { amount: money(estimates) })}</span>
              ) : null}
            </span>
          );
        },
      },
    );
    if (canManage) {
      list.push({
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: ({ job }) =>
          job.status === 'open' ? (
            <DropdownMenu
              label={tr(m.rowActions, { name: job.number })}
              trigger={<IconButton icon={MoreHorizontal} size="sm" label={tr(m.rowActions, { name: job.number })} />}
              items={[
                { id: 'complete', label: tr(m.completeJob), icon: CheckCheck, onSelect: () => complete(job) },
                { id: 'view', label: tr(m.viewJob), icon: FolderOpen, onSelect: () => view(job) },
                { id: 'edit', label: tr(m.editJob), icon: Pencil, onSelect: () => edit(job) },
                { separator: true },
                { id: 'cancel', label: tr(m.cancelJob), icon: Trash2, tone: 'danger', onSelect: () => cancel(job) },
              ]}
            />
          ) : null,
      });
    }
    return list;
  }, [tr, L, num, date, money, path, daysOpen, showVehicle, canManage, complete, edit, cancel, view]);

  return (
    <DataTable
      caption={tr(m.jobsTitle)}
      rows={rows}
      rowKey={(row) => row.job.id}
      columns={columns}
      onRowClick={(row) => view(row.job)}
      search={{ placeholder: tr(m.searchJobs), text: (row) => row.searchText }}
      toolbar={toolbar}
      empty={empty}
      bare={bare}
      pageSize={pageSize}
      rowClassName={(row) => (row.job.status === 'open' ? 'bg-warn-soft/30' : undefined)}
      csv={{
        filename: `${csvName}.csv`,
        headers: [
          tr(m.colJobNo),
          tr(terms.plate),
          tr(m.csvFleetNo),
          tr(m.jobOpenedDate),
          tr(m.jobCompletedDate),
          tr(common.type),
          tr(m.colJobWork),
          tr(m.colJobWorkshop),
          tr(m.colOdometer),
          tr(m.colLabour),
          tr(m.colParts),
          tr(m.colJobTotal),
          tr(m.jobInputVat),
          tr(common.status),
        ],
        row: ({ job, vehicle, total }) => [
          job.number,
          vehicle ? L(vehicle, 'plate') : '',
          vehicle?.code ?? '',
          job.date,
          job.completedDate ?? '',
          tr(maintenanceType[job.type]),
          L(job, 'description'),
          L(job, 'vendor'),
          job.odometerKm,
          csvMoney(job.labourCost),
          csvMoney(job.partsCost),
          csvMoney(total),
          csvMoney(job.vat),
          tr(maintenanceStatus[job.status]),
        ],
      }}
    />
  );
}
