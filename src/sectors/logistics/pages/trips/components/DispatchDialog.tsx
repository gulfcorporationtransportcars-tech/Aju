/**
 * Dispatch a booked trip. Shows the store's pre-dispatch checklist first, so
 * every refusal is explained before the button is pressed: expired Mulkiya,
 * insurance or licence, cargo over the payload, a busy truck or driver, a
 * missing or expired gate pass. Gate-pass issues can be overridden by the
 * logistics manager — directly when the manager is signed in, or with the
 * manager's approval PIN at the dispatcher's desk.
 */
import { useState, type FormEvent } from 'react';
import { CalendarClock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { approvalPinLockSecondsRemaining, checkManagerPin } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import type { Result } from '@/core/types';
import { Alert, Button, ConfirmDialog, Field, Input, KeyValue, LinkButton, Modal, PinPad, useToast } from '@/core/ui';
import {
  dispatchReadiness,
  dispatchTrip,
  errorMessage,
  payloadCapacityTons,
  terms,
  tripAction,
  tripResources,
  useLogisticsQuery,
  type DispatchIssueCode,
  type DispatchTripError,
  type Trip,
} from '@/sectors/logistics/data';
import { useTripPermissions } from '../hooks';
import { formatQuantity, wholeCode } from '../lib';
import { m } from '../messages';
import { IssueList } from './IssueList';
import { Plate, RouteLabel } from './TripBits';

const FORM_ID = 'trip-dispatch-form';
/** Dispatching this far ahead of the planned pickup is unusual enough to say what it means for the record. */
const EARLY_DISPATCH_MS = 60 * 60_000;

/** Issues fixed by renewing a document (rather than by choosing another truck or driver). */
const DOCUMENT_CODES: ReadonlySet<DispatchIssueCode> = new Set([
  'mulkiya_expired',
  'insurance_expired',
  'trailer_mulkiya_expired',
  'license_expired',
  'gate_pass_missing',
  'gate_pass_expired',
  'driver_port_pass_expired',
]);

export function DispatchDialog({
  trip,
  open,
  onClose,
  onChangeAssignment,
}: {
  trip: Trip;
  open: boolean;
  onClose: () => void;
  /** Switch to the assignment dialog (offered when the checklist blocks the dispatch). */
  onChangeAssignment: () => void;
}) {
  const { tr, L, dateTime } = useI18n();
  const toast = useToast();
  const { path } = useWorkspace();
  const { canApprove } = useTripPermissions();
  const [openedAt] = useState(() => Date.now());
  const early = Date.parse(trip.pickupAt) - openedAt > EARLY_DISPATCH_MS;
  const readiness = useLogisticsQuery((data) => dispatchReadiness(data, trip), [trip]);
  const { truck, trailer, driver } = useLogisticsQuery((data) => tripResources(data, trip), [trip]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmOverride, setConfirmOverride] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const blocked = readiness.blocking.length > 0;
  const needsOverride = !blocked && readiness.overridable.length > 0;
  const hasDocumentIssue = readiness.issues.some((issue) => DOCUMENT_CODES.has(issue.code));
  const noteText = note.trim() || undefined;

  const finish = (result: Result<Trip, DispatchTripError>, overridden: boolean) => {
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(overridden ? m.tripDispatchedOverride : m.tripDispatched, { waybill: wholeCode(trip.waybillNo) }));
    onClose();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    if (!needsOverride) finish(dispatchTrip(trip.id, { note: noteText }), false);
    else if (canApprove) setConfirmOverride(true);
    else {
      setPinError(null);
      setPinOpen(true);
    }
  };

  const [checkingPin, setCheckingPin] = useState(false);
  const approveWithPin = async (pin: string) => {
    if (checkingPin) return;
    // On the office server the server checks the PIN first, and the action then finds the approval.
    setCheckingPin(true);
    const check = await checkManagerPin('logistics', pin);
    setCheckingPin(false);
    if (check === 'network') {
      setPinError(tr(common.serverNoAnswer));
      return;
    }
    const result = dispatchTrip(trip.id, { override: true, managerPin: pin, note: noteText });
    if (!result.ok && result.error === 'override_forbidden') {
      // Five wrong PINs lock the department's approvals for a minute: say so rather than "wrong PIN".
      const seconds = approvalPinLockSecondsRemaining('logistics');
      setPinError(seconds > 0 ? tr(m.pinLocked, { seconds }) : tr(m.wrongPin));
      return;
    }
    setPinError(null);
    setPinOpen(false);
    finish(result, true);
  };

  const capacityTons = truck && (truck.type !== 'tractor_head' || trailer) ? payloadCapacityTons(truck, trailer) : null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title={tr(m.dispatchTitle, { waybill: trip.waybillNo })}
        description={<RouteLabel originId={trip.originId} destinationId={trip.destinationId} />}
        footer={
          <>
            <Button onClick={onClose}>{tr(common.cancel)}</Button>
            {blocked ? <Button onClick={onChangeAssignment}>{tr(m.changeAssignment)}</Button> : null}
            <Button type="submit" form={FORM_ID} variant="primary" disabled={blocked} icon={needsOverride ? ShieldAlert : undefined}>
              {needsOverride ? tr(canApprove ? m.dispatchWithOverride : m.dispatchWithPin) : tr(tripAction.dispatch)}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {error ? <Alert tone="bad">{error}</Alert> : null}

          <KeyValue
            columns={2}
            dense
            items={[
              {
                label: tr(terms.truck),
                value: truck ? (
                  <span className="inline-flex flex-wrap items-center gap-x-2">
                    <span className="num">{truck.code}</span>
                    <Plate vehicle={truck} />
                  </span>
                ) : (
                  <span className="text-ink-3">{tr(m.notAssigned)}</span>
                ),
              },
              {
                label: tr(terms.driver),
                value: driver ? L(driver) : <span className="text-ink-3">{tr(m.notAssigned)}</span>,
              },
              ...(trailer
                ? [
                    {
                      label: tr(terms.trailer),
                      value: (
                        <span className="inline-flex flex-wrap items-center gap-x-2">
                          <span className="num">{trailer.code}</span>
                          <Plate vehicle={trailer} />
                        </span>
                      ),
                    },
                  ]
                : []),
              {
                label: tr(m.cargoVsPayload),
                value:
                  capacityTons !== null
                    ? tr(m.payloadUse, { weight: formatQuantity(trip.cargo.weightTons), capacity: formatQuantity(capacityTons) })
                    : tr(m.weightTons, { n: formatQuantity(trip.cargo.weightTons) }),
              },
            ]}
          />

          {readiness.ready ? (
            <Alert tone="good" icon={ShieldCheck} title={tr(m.checksPassedTitle)}>
              {tr(m.checksPassedBody)}
            </Alert>
          ) : (
            <section aria-labelledby="dispatch-checklist-heading" className="flex flex-col gap-2">
              <h3 id="dispatch-checklist-heading" className="text-sm font-semibold text-ink">
                {tr(blocked ? m.cannotDispatchTitle : m.overrideNeededTitle)}
              </h3>
              <IssueList issues={readiness.issues} />
              {needsOverride ? <p className="text-[13px] text-ink-2">{tr(canApprove ? m.overrideHintManager : m.overrideHintPin)}</p> : null}
              {hasDocumentIssue ? (
                <div>
                  <LinkButton to={path('compliance')} size="sm" variant="outline">
                    {tr(m.openCompliance)}
                  </LinkButton>
                </div>
              ) : null}
            </section>
          )}

          {!blocked && early ? (
            <Alert tone="warn" icon={CalendarClock} title={tr(m.earlyDispatchTitle, { time: dateTime(trip.pickupAt) })}>
              <span data-testid="early-dispatch-note">{tr(m.earlyDispatchBody)}</span>
            </Alert>
          ) : null}

          {!blocked ? (
            <Field label={tr(m.dispatchNote)} hint={tr(m.optionalNoteHint)}>
              <Input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} dir="auto" />
            </Field>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmOverride}
        title={tr(m.overrideConfirmTitle)}
        message={tr(m.overrideConfirmBody, { waybill: trip.waybillNo })}
        confirmLabel={tr(m.dispatchWithOverride)}
        onCancel={() => setConfirmOverride(false)}
        onConfirm={() => {
          setConfirmOverride(false);
          finish(dispatchTrip(trip.id, { override: true, note: noteText }), true);
        }}
      />

      <Modal open={pinOpen} onClose={() => setPinOpen(false)} size="sm" title={tr(m.pinTitle)} description={tr(m.pinBody, { waybill: trip.waybillNo })}>
        <PinPad label={tr(m.pinLabel)} onComplete={(pin) => void approveWithPin(pin)} error={pinError} busy={checkingPin} autoFocus className="mx-auto" />
      </Modal>
    </>
  );
}
