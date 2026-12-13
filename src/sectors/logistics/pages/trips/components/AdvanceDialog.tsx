/**
 * Move a trip along the road: "Mark in transit" (leaving the yard or a
 * checkpoint) and "Arrive at checkpoint" (a port gate, a border crossing, a
 * rest stop). Both take an optional place and note; a trip may pass any
 * number of checkpoints.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { CalendarClock } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, Combobox, Field, Modal, Textarea, useToast, type ComboOption } from '@/core/ui';
import { advanceTrip, errorMessage, LOCATIONS, locationKind, routePath, tripAction, type Trip } from '@/sectors/logistics/data';
import { wholeCode } from '../lib';
import { m } from '../messages';
import { RouteLabel } from './TripBits';

const FORM_ID = 'trip-advance-form';

/**
 * Where the truck most likely is for this step. Leaving: where it was last recorded (the origin for a
 * fresh dispatch). Stopping: the next port, free zone or border ahead on the route; a route without one
 * starts empty, because a roadside stop could be anywhere.
 */
function defaultLocation(trip: Trip, target: 'in_transit' | 'at_checkpoint', path: readonly string[]): string | null {
  const lastRecorded = [...trip.statusHistory].reverse().find((event) => event.locationId)?.locationId ?? null;
  if (target === 'in_transit') return lastRecorded ?? trip.originId;
  const lastIndex = lastRecorded ? path.indexOf(lastRecorded) : 0;
  const ahead = path.slice(Math.max(lastIndex, 0) + 1);
  const stops = new Set(LOCATIONS.filter((location) => location.kind !== 'city').map((location) => location.id));
  return ahead.find((id) => stops.has(id)) ?? null;
}

export function AdvanceDialog({
  trip,
  target,
  open,
  onClose,
}: {
  trip: Trip;
  target: 'in_transit' | 'at_checkpoint';
  open: boolean;
  onClose: () => void;
}) {
  const { tr, L, dateTime } = useI18n();
  const toast = useToast();
  const path = useMemo(() => routePath(trip.originId, trip.destinationId), [trip.originId, trip.destinationId]);
  const [openedAt] = useState(() => Date.now());
  /** Leaving with the goods before the planned pickup: the store records the pickup as the departure. */
  const leavesEarly = target === 'in_transit' && openedAt < Date.parse(trip.pickupAt);
  const [locationId, setLocationId] = useState<string | null>(() => defaultLocation(trip, target, path));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const options = useMemo<ComboOption[]>(() => {
    const onRoute = new Set(path);
    const option = (id: string): ComboOption | null => {
      const location = LOCATIONS.find((candidate) => candidate.id === id);
      if (!location) return null;
      return {
        value: location.id,
        label: L(location),
        hint: onRoute.has(location.id) ? tr(m.onTheRoute) : tr(locationKind[location.kind]),
      };
    };
    const rest = LOCATIONS.filter((location) => !onRoute.has(location.id)).map((location) => location.id);
    return [...path, ...rest].map(option).filter((entry): entry is ComboOption => entry !== null);
  }, [path, L, tr]);

  const action = target === 'in_transit' ? 'depart' : 'checkpoint';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = advanceTrip(trip.id, target, { note: note.trim() || undefined, locationId });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(target === 'in_transit' ? m.tripDeparted : m.tripAtCheckpoint, { waybill: wholeCode(trip.waybillNo) }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(tripAction[action])}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-medium text-ink">{trip.waybillNo}</span>
          <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short />
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary">
            {tr(tripAction[action])}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error ? <Alert tone="bad">{error}</Alert> : null}
        {leavesEarly ? (
          <Alert tone="warn" icon={CalendarClock} title={tr(m.earlyDepartTitle, { time: dateTime(trip.pickupAt) })}>
            <span data-testid="early-depart-note">{tr(m.earlyDepartBody)}</span>
          </Alert>
        ) : null}
        <Field
          label={tr(target === 'at_checkpoint' ? m.checkpointPlace : m.departedFrom)}
          hint={tr(target === 'at_checkpoint' ? m.checkpointPlaceHint : m.placeOptionalHint)}
        >
          <Combobox options={options} value={locationId} onChange={setLocationId} placeholder={tr(m.choosePlace)} clearable />
        </Field>
        <Field label={tr(common.notes)} hint={tr(target === 'at_checkpoint' ? m.checkpointNoteHint : m.optionalNoteHint)}>
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={300} dir="auto" />
        </Field>
      </form>
    </Modal>
  );
}
