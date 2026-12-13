/**
 * Two-step confirmation for an action that cannot be undone and needs a
 * reason on record (void an invoice, reverse a payment): the reason first,
 * then an explicit confirmation. The caller runs the store action and returns
 * the bilingual error to show, or `null` on success.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import { Alert, Button, ConfirmDialog, Field, Modal, Textarea } from '@/core/ui';
import { errorMessage } from '@/sectors/logistics/data';
import { m } from '../messages';

export interface ReasonConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  /** What the action does, shown above the reason field. */
  note?: ReactNode;
  /** When set, the action cannot go ahead: the message is shown and the submit button is disabled. */
  blocked?: ReactNode;
  reasonLabel?: string;
  reasonHint?: string;
  /** Label of the destructive button, used on both steps. */
  actionLabel: string;
  confirmTitle: string;
  confirmMessage: string;
  /** Runs the action with the trimmed reason; returns an error message, or `null` when it succeeded. */
  onConfirm: (reason: string) => string | null;
  formId: string;
}

export function ReasonConfirmDialog({
  open,
  onClose,
  title,
  description,
  note,
  blocked,
  reasonLabel,
  reasonHint,
  actionLabel,
  confirmTitle,
  confirmMessage,
  onConfirm,
  formId,
}: ReasonConfirmDialogProps) {
  const { tr } = useI18n();
  const [reason, setReason] = useState('');
  /** Only an emptied or submitted field is called out as missing. */
  const [edited, setEdited] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = reason.trim() === '';
  const isBlocked = blocked != null && blocked !== false;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setEdited(true);
    if (!missing && !isBlocked) setConfirming(true);
  };

  const confirm = () => {
    setConfirming(false);
    const failure = onConfirm(reason.trim());
    if (failure) setError(failure);
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={title}
        description={description}
        footer={
          <>
            <Button onClick={onClose}>{tr(m.goBack)}</Button>
            <Button type="submit" form={formId} variant="danger" disabled={missing || isBlocked}>
              {actionLabel}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {error ? <Alert tone="bad">{error}</Alert> : null}
          {isBlocked ? <Alert tone="warn">{blocked}</Alert> : note ? <Alert tone="info">{note}</Alert> : null}
          <Field label={reasonLabel ?? tr(m.reason)} required hint={reasonHint} error={edited && missing ? tr(errorMessage('reason_required')) : undefined}>
            <Textarea
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setEdited(true);
              }}
              rows={3}
              maxLength={300}
              dir="auto"
              disabled={isBlocked}
              name="reason"
            />
          </Field>
        </form>
      </Modal>
      <ConfirmDialog
        open={confirming}
        tone="danger"
        title={confirmTitle}
        message={confirmMessage}
        confirmLabel={actionLabel}
        cancelLabel={tr(m.goBack)}
        onCancel={() => setConfirming(false)}
        onConfirm={confirm}
      />
    </>
  );
}
