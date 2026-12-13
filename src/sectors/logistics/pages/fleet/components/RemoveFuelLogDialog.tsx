/** Remove a fuel log entered by mistake: a reason, then an explicit confirmation. Its cost is reversed in the ledger. */
import { useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { Alert, Button, ConfirmDialog, Field, Modal, Textarea, useToast } from '@/core/ui';
import { errorMessage, removeFuelLog, type FuelLog, type LogisticsErrorCode, type Vehicle } from '@/sectors/logistics/data';
import { m } from '../messages';
import { Plate } from './bits';

const FORM_ID = 'fuel-remove-form';

export function RemoveFuelLogDialog({ log, vehicle, open, onClose }: { log: FuelLog; vehicle: Vehicle | undefined; open: boolean; onClose: () => void }) {
  const { tr, money, date } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [edited, setEdited] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);
  const missing = reason.trim() === '';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setEdited(true);
    if (!missing) setConfirming(true);
  };

  const confirm = () => {
    setConfirming(false);
    const result = removeFuelLog(log.id, reason.trim());
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(tr(m.fillRemoved, { number: log.number }));
    onClose();
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.removeFillTitle, { number: log.number })}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {vehicle ? <Plate vehicle={vehicle} className="font-medium text-ink" /> : null}
            <span className="tabular">{date(log.date)}</span>
            <span className="num">{money(log.cost)}</span>
          </span>
        }
        footer={
          <>
            <Button onClick={onClose}>{tr(m.keepFill)}</Button>
            <Button type="submit" form={FORM_ID} variant="danger" disabled={missing}>
              {tr(m.removeFill)}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
          <Field label={tr(m.removeReason)} required hint={tr(m.removeReasonHint)} error={edited && missing ? tr(errorMessage('reason_required')) : undefined}>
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
        title={tr(m.removeConfirmTitle, { number: log.number })}
        message={tr(m.removeConfirmBody, { amount: money(log.net) })}
        confirmLabel={tr(m.removeFill)}
        cancelLabel={tr(m.keepFill)}
        onCancel={() => setConfirming(false)}
        onConfirm={confirm}
      />
    </>
  );
}
