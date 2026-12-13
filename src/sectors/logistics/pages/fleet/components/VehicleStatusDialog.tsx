/**
 * Set a vehicle's status by hand: available, in the workshop or out of
 * service. "On trip" is set only by dispatch, so a vehicle that is out on a
 * trip cannot be changed here, and one with an open job card cannot be made
 * available.
 */
import { useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, cn, Modal, useToast } from '@/core/ui';
import { errorMessage, setVehicleStatus, useLogistics, vehicleStatus, type LogisticsErrorCode, type Vehicle, type VehicleStatus } from '@/sectors/logistics/data';
import { m, vehicleStatusHint } from '../messages';
import { Plate, VehicleStatusBadge } from './bits';

const FORM_ID = 'vehicle-status-form';
type ManualStatus = Exclude<VehicleStatus, 'on_trip'>;
const MANUAL: readonly ManualStatus[] = ['available', 'in_workshop', 'out_of_service'];

export function VehicleStatusDialog({ vehicle, open, onClose }: { vehicle: Vehicle; open: boolean; onClose: () => void }) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const hasOpenJob = useLogistics((state) => state.maintenanceJobs.some((job) => job.vehicleId === vehicle.id && job.status === 'open'));
  const onTrip = vehicle.status === 'on_trip';
  const [choice, setChoice] = useState<ManualStatus | null>(null);
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);

  /** What the store would answer for a choice, so the reason is on screen before the button is pressed. */
  const blockOf = (status: ManualStatus): LogisticsErrorCode | null =>
    onTrip ? 'vehicle_on_trip' : status === 'available' && hasOpenJob ? 'open_maintenance_job' : null;
  const disabled = choice === null || choice === vehicle.status || blockOf(choice) !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (choice === null || disabled) return;
    const result = setVehicleStatus(vehicle.id, choice);
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(tr(m.statusSaved, { plate: L(vehicle, 'plate'), status: tr(vehicleStatus[choice]) }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(m.statusTitle)}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Plate vehicle={vehicle} className="font-medium text-ink" />
          <span>{L(vehicle)}</span>
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={disabled}>
            {tr(m.statusSave)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        {onTrip ? <Alert tone="warn">{tr(errorMessage('vehicle_on_trip'))}</Alert> : null}
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <span>{tr(m.statusCurrent)}</span>
          <VehicleStatusBadge status={vehicle.status} />
        </div>
        <fieldset className="flex flex-col gap-2" disabled={onTrip}>
          <legend className="mb-2 text-sm font-medium text-ink">{tr(m.statusNew)}</legend>
          {MANUAL.map((status) => {
            const block = onTrip ? null : blockOf(status);
            const current = status === vehicle.status;
            const selected = choice === status;
            return (
              <label
                key={status}
                className={cn(
                  'flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors',
                  selected ? 'border-accent bg-accent-soft/50' : 'border-line bg-surface',
                  current || block || onTrip ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:border-line-strong',
                )}
              >
                <input
                  type="radio"
                  name="vehicle-status"
                  value={status}
                  checked={selected}
                  disabled={current || Boolean(block) || onTrip}
                  onChange={() => {
                    setChoice(status);
                    setRefusal(null);
                  }}
                  className="mt-1 size-4 shrink-0 accent-accent"
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
                    {tr(vehicleStatus[status])}
                    {current ? <span className="text-[13px] font-normal text-ink-2">({tr(m.statusCurrent)})</span> : null}
                  </span>
                  <span className="mt-0.5 block text-[13px] text-ink-2">{block ? tr(errorMessage(block)) : tr(vehicleStatusHint[status])}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      </form>
    </Modal>
  );
}
