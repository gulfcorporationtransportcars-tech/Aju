/**
 * Proof of delivery: who received the goods, when, in what condition, and the
 * receiver's signature. Saving it delivers the trip, releases the truck,
 * trailer and driver, and posts the trip's costs.
 */
import { useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, Modal, Select, SignaturePad, Textarea, useToast } from '@/core/ui';
import { errorMessage, POD_CONDITIONS, podCondition, recordPod, terms, tripAction, type PodCondition, type Trip } from '@/sectors/logistics/data';
import { fromLocalParts, shrinkSignature, toLocalParts } from '../lib';
import { m } from '../messages';
import { RouteLabel } from './TripBits';

const FORM_ID = 'trip-pod-form';
/** The store tolerates a clock a few minutes ahead; so does the form. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

export function PodDialog({ trip, open, onClose }: { trip: Trip; open: boolean; onClose: () => void }) {
  const { tr, L, dateTime } = useI18n();
  const toast = useToast();
  const [openedAt] = useState(() => Date.now());
  const [receiverName, setReceiverName] = useState('');
  const [receiverId, setReceiverId] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [receivedDate, setReceivedDate] = useState<ISODate | ''>(() => toLocalParts(openedAt).date);
  const [receivedTime, setReceivedTime] = useState(() => toLocalParts(openedAt).time);
  /** Until the time is edited the delivery is stamped "now" by the store, not at the minute the dialog opened. */
  const [timeEdited, setTimeEdited] = useState(false);
  const [condition, setCondition] = useState<PodCondition>('good');
  const [remarks, setRemarks] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  /** The name was typed in (and perhaps cleared again): only then is an empty name called out. */
  const [nameEdited, setNameEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastStep = trip.statusHistory[trip.statusHistory.length - 1];
  const lastStepMs = lastStep ? Date.parse(lastStep.at) : null;
  const typedAt = fromLocalParts(receivedDate, receivedTime);
  const typedMs = typedAt ? Date.parse(typedAt) : NaN;
  // The inputs carry minutes, the status log carries seconds: a time in the same minute as the last step means "right after it".
  const receivedMs = lastStepMs !== null && typedMs < lastStepMs && lastStepMs - typedMs < 60_000 ? lastStepMs : typedMs;
  const receivedAt = Number.isFinite(receivedMs) ? new Date(receivedMs).toISOString() : null;
  const timeInvalid = timeEdited && (!receivedAt || receivedMs > Date.now() + FUTURE_TOLERANCE_MS || (lastStepMs !== null && receivedMs < lastStepMs));
  const nameMissing = receiverName.trim() === '';
  const remarksMissing = condition !== 'good' && remarks.trim() === '';
  const invalid = nameMissing || remarksMissing || timeInvalid;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setNameEdited(true);
    if (invalid || saving) return;
    setSaving(true);
    try {
      const image = signature ? await shrinkSignature(signature) : null;
      const result = recordPod(trip.id, {
        receiverName: receiverName.trim(),
        receiverId: receiverId.trim(),
        receiverPhone: receiverPhone.trim(),
        signature: image,
        condition,
        remarks: remarks.trim(),
        ...(timeEdited && receivedAt ? { receivedAt } : {}),
      });
      if (!result.ok) {
        setError(tr(errorMessage(result.error)));
        return;
      }
      toast.success(tr(m.podSaved, { waybill: trip.waybillNo }), { description: tr(m.podSavedDetail) });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(tripAction.deliver)}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-medium text-ink">{trip.waybillNo}</span>
          <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short />
          <span>{L(trip.consignee)}</span>
        </span>
      }
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            {tr(common.cancel)}
          </Button>
          <Button type="submit" form={FORM_ID} variant="primary" loading={saving} disabled={invalid}>
            {tr(m.savePod)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
          <Field label={tr(m.receiverName)} required error={nameEdited && nameMissing ? tr(errorMessage('receiver_required')) : undefined}>
            <Input
              value={receiverName}
              onChange={(event) => {
                setReceiverName(event.target.value);
                setNameEdited(true);
              }}
              maxLength={80}
              dir="auto"
              autoComplete="off"
            />
          </Field>
          <Field label={tr(m.receiverId)}>
            <Input value={receiverId} onChange={(event) => setReceiverId(event.target.value)} maxLength={30} ltr autoComplete="off" />
          </Field>
          <Field label={tr(m.receiverPhone)}>
            <Input
              value={receiverPhone}
              onChange={(event) => setReceiverPhone(event.target.value)}
              maxLength={20}
              ltr
              type="tel"
              inputMode="tel"
              placeholder="+968"
              autoComplete="off"
            />
          </Field>
          <Field label={tr(m.conditionOfGoods)} required>
            <Select
              value={condition}
              onChange={(value) => setCondition(value as PodCondition)}
              options={POD_CONDITIONS.map((value) => ({ value, label: tr(podCondition[value]) }))}
            />
          </Field>
          <Field
            label={tr(m.receivedDate)}
            error={timeInvalid ? tr(errorMessage('invalid_received_at')) : undefined}
            hint={lastStep ? tr(m.lastStepAt, { time: dateTime(lastStep.at) }) : undefined}
          >
            <DateInput
              value={receivedDate}
              max={todayISO()}
              onChange={(value) => {
                setReceivedDate(value);
                setTimeEdited(true);
              }}
            />
          </Field>
          <Field label={tr(m.receivedTime)} hint={tr(m.omanTimeHint)}>
            <Input
              type="time"
              value={receivedTime}
              invalid={timeInvalid}
              ltr
              onChange={(event) => {
                setReceivedTime(event.target.value);
                setTimeEdited(true);
              }}
            />
          </Field>
        </div>
        <Field
          label={tr(m.remarks)}
          required={condition !== 'good'}
          hint={condition === 'good' ? tr(m.remarksHint) : undefined}
          error={remarksMissing ? tr(m.remarksRequired) : undefined}
        >
          <Textarea
            value={remarks}
            onChange={(event) => setRemarks(event.target.value)}
            rows={2}
            maxLength={300}
            dir="auto"
          />
        </Field>
        <div>
          <SignaturePad label={tr(terms.signature)} value={signature} onChange={setSignature} height={170} disabled={saving} />
          {signature ? null : <p className="mt-1.5 text-[13px] text-ink-2">{tr(m.signatureHint)}</p>}
        </div>
      </form>
    </Modal>
  );
}
