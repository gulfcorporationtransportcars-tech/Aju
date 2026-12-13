/** Vehicle file, workshop: the vehicle's job cards (open first) and what its maintenance has cost. */
import { useMemo } from 'react';
import { CheckCheck, Plus, Wallet, Wrench } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Button, EmptyState, Money, Panel, StatTile } from '@/core/ui';
import { useLogistics, type Vehicle } from '@/sectors/logistics/data';
import type { JobActions } from '../components/JobActions';
import { JobsTable } from '../components/JobsTable';
import { buildJobRows } from '../lib';
import { m } from '../messages';

export function WorkshopTab({ vehicle, canManage, jobs }: { vehicle: Vehicle; canManage: boolean; jobs: JobActions }) {
  const { tr, date } = useI18n();
  const maintenanceJobs = useLogistics((state) => state.maintenanceJobs);
  const rows = useMemo(
    () => buildJobRows({ maintenanceJobs: maintenanceJobs.filter((job) => job.vehicleId === vehicle.id), vehicles: [vehicle] }),
    [maintenanceJobs, vehicle],
  );
  const open = rows.filter((row) => row.job.status === 'open');
  const completed = rows.filter((row) => row.job.status === 'completed');
  const spend = completed.reduce((sum, row) => sum + row.total, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label={tr(m.workshopOpenJobs)} value={open.length} icon={Wrench} tone={open.length > 0 ? 'warn' : 'neutral'} />
        <StatTile label={tr(m.workshopCompletedJobs)} value={completed.length} icon={CheckCheck} tone="neutral" />
        <StatTile
          className="col-span-2 lg:col-span-1"
          label={tr(m.workshopTotalSpend)}
          value={<Money value={spend} />}
          hint={vehicle.lastServiceDate ? `${tr(m.lastService)}: ${date(vehicle.lastServiceDate)}` : undefined}
          icon={Wallet}
        />
      </div>
      <Panel
        title={tr(m.workshopTabTitle)}
        subtitle={tr(m.jobsSubtitle)}
        padding="none"
        actions={
          canManage ? (
            <Button size="sm" icon={Plus} onClick={() => jobs.create({ vehicleId: vehicle.id })}>
              {tr(m.newJob)}
            </Button>
          ) : undefined
        }
      >
        <JobsTable
          bare
          rows={rows}
          actions={jobs}
          canManage={canManage}
          csvName={`workshop-${vehicle.code}`}
          empty={
            <EmptyState
              icon={Wrench}
              title={tr(m.workshopTabEmptyTitle)}
              description={tr(m.workshopTabEmptyBody)}
              action={
                canManage ? (
                  <Button variant="primary" icon={Plus} onClick={() => jobs.create({ vehicleId: vehicle.id })}>
                    {tr(m.newJob)}
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </Panel>
    </div>
  );
}
