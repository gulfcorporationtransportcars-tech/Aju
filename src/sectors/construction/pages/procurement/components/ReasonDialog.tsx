/**
 * A decision that needs a written reason (reject, cancel, close with the balance dropped). The caller runs the
 * store action in `onSubmit` and returns its error message, shown in place, or `null` once it went through.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import { Alert, Button, Field, Modal, Textarea } from '@/core/ui';
import { errorMessage } from '@/sectors/construction/data';
import { m } from '../messages';

export interface ReasonDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  /** Label of the button that backs out. */
  cancelLabel: string;
  /** `danger` for decisions that end a document. */
  tone?: 'default' | 'danger';
  /** Returns the message of a refusal, or `null` when the action succeeded. */
  onSubmit: (reason: string) => string | null;
}

export function ReasonDialog({ open, onClose, title, description, confirmLabel, cancelLabel, tone = 'default', onSubmit }: ReasonDialogProps) {
  const { tr } = useI18n();
  const formId = useId();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setTouched(false);
    setError(null);
  }, [open]);

  const missing = reason.trim() === '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>{cancelLabel}</Button>
          <Button type="submit" form={formId} variant={tone === 'danger' ? 'danger' : 'primary'} disabled={missing} data-testid="reason-submit">
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (missing) {
            setTouched(true);
            return;
          }
          const refusal = onSubmit(reason.trim());
          if (refusal) setError(refusal);
        }}
      >
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <Field label={tr(m.reason)} required error={touched && missing ? tr(errorMessage('reason_required')) : undefined}>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            onBlur={() => setTouched(true)}
            rows={3}
            maxLength={240}
            placeholder={tr(m.reasonPlaceholder)}
            dir="auto"
            name="reason"
          />
        </Field>
      </form>
    </Modal>
  );
}
