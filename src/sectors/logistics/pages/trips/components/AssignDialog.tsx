/** Assign or change the truck, trailer and driver of a booked trip. */
import { useMemo, useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, Modal, useToast } from '@/core/ui';
import { assignTrip, defaultDriverAllowance, errorMessage, getLogistics, tripAction, useLogistics, type Trip } from '@/sectors/logistics/data';
import { wholeCode } from '../lib';
import { m } from '../messages';
import { AssignmentFields, checkAssignment, type AssignmentValue } from './AssignmentFields';
import { RouteLabel } from './TripBits';

const FORM_ID = 'trip-assign-form';

function initialValue(trip: Trip): AssignmentValue {
  const driver = trip.driverId ? getLogistics().drivers.find((candidate) => candidate.id === trip.driverId) : undefined;
  const rule = driver ? defaultDriverAllowance(driver, trip.distanceKm) : null;
  return {
    truckId: trip.truckId,
    trailerId: trip.trailerId,
    driverId: trip.driverId,
    allowance: driver ? trip.costs.driverAllowance : null,
    // An allowance that differs from the driver's rule was set by hand: keep it.
    allowanceTouched: driver ? trip.costs.driverAllowance !== rule : false,
    includeBusy: false,
  };
}

export function AssignDialog({ trip, open, onClose }: { trip: Trip; open: boolean; onClose: () => void }) {
  const { tr } = useI18n();
  const toast = useToast();
  const data = useLogistics();
  const [value, setValue] = useState<AssignmentValue>(() => initialValue(trip));
  const [error, setError] = useState<string | null>(null);

  const shipment = useMemo(
    () => ({ originId: trip.originId, destinationId: trip.destinationId, distanceKm: trip.distanceKm, cargo: trip.cargo }),
    [trip.originId, trip.destinationId, trip.distanceKm, trip.cargo],
  );
  const check = useMemo(() => checkAssignment(data, shipment, value), [data, shipment, value]);
  const amountValid = value.allowance !== null || !check.driver;
  const blocking = check.issues.filter((issue) => !issue.overridable);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!check.complete || !check.truck || !check.driver || !amountValid) return;
    const result = assignTrip(trip.id, {
      truckId: check.truck.id,
      trailerId: check.trailer?.id ?? null,
      driverId: check.driver.id,
      ...(value.allowance !== null ? { driverAllowance: value.allowance } : {}),
    });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.assignmentSaved, { waybill: wholeCode(trip.waybillNo) }), blocking.length ? { description: tr(m.assignmentSavedWithIssues) } : undefined);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(tripAction.assign)}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-medium text-ink">{trip.waybillNo}</span>
          <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short />
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={!check.complete || !amountValid}>
            {tr(m.saveAssignment)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <AssignmentFields
          shipment={shipment}
          value={value}
          onChange={(next) => {
            setValue(next);
            setError(null);
          }}
        />
        {check.complete && blocking.length > 0 ? <Alert tone="warn">{tr(m.assignAnywayNote)}</Alert> : null}
      </form>
    </Modal>
  );
}
