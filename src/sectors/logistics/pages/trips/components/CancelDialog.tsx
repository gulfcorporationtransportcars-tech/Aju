/** Cancel a trip that has not been delivered: a reason, then an explicit confirmation. */
import { useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { Alert, Button, ConfirmDialog, Field, Modal, Textarea, useToast } from '@/core/ui';
import { cancelTrip, errorMessage, isActiveTrip, tripAction, type Trip } from '@/sectors/logistics/data';
import { wholeCode } from '../lib';
import { m } from '../messages';
import { RouteLabel } from './TripBits';

const FORM_ID = 'trip-cancel-form';

export function CancelDialog({ trip, open, onClose }: { trip: Trip; open: boolean; onClose: () => void }) {
  const { tr } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState('');
  /** A reason was typed (and perhaps cleared again): only then is an empty reason called out. */
  const [edited, setEdited] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = reason.trim() === '';
  const onRoad = isActiveTrip(trip);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setEdited(true);
    if (!missing) setConfirming(true);
  };

  const confirm = () => {
    setConfirming(false);
    const result = cancelTrip(trip.id, reason.trim());
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.tripCancelled, { waybill: wholeCode(trip.waybillNo) }));
    onClose();
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={tr(tripAction.cancel)}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="num font-medium text-ink">{trip.waybillNo}</span>
            <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short />
          </span>
        }
        footer={
          <>
            <Button onClick={onClose}>{tr(m.keepTrip)}</Button>
            <Button type="submit" form={FORM_ID} variant="danger" disabled={missing}>
              {tr(tripAction.cancel)}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {error ? <Alert tone="bad">{error}</Alert> : null}
          {onRoad ? <Alert tone="warn">{tr(m.cancelOnRoadNote)}</Alert> : null}
          <Field
            label={tr(m.cancelReason)}
            required
            hint={tr(m.cancelReasonHint)}
            error={edited && missing ? tr(errorMessage('reason_required')) : undefined}
          >
            <Textarea
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setEdited(true);
              }}
              rows={3}
              maxLength={300}
              dir="auto"
            />
          </Field>
        </form>
      </Modal>
      <ConfirmDialog
        open={confirming}
        tone="danger"
        title={tr(m.cancelConfirmTitle, { waybill: trip.waybillNo })}
        message={tr(onRoad ? m.cancelConfirmBodyOnRoad : m.cancelConfirmBody)}
        confirmLabel={tr(tripAction.cancel)}
        cancelLabel={tr(m.keepTrip)}
        onCancel={() => setConfirming(false)}
        onConfirm={confirm}
      />
    </>
  );
}
