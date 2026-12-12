/** Set, change or clear a user's 4-digit PIN (fast sign-in for restaurant staff, approvals for managers). */
import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { setUserPin, type User, type UserAdminError } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { ADORNMENT_BUTTON, Alert, Badge, Button, cn, ConfirmDialog, Field, Input, Modal, useToast } from '@/core/ui';
import { adminErrorField, adminErrorMessage, isValidPin, pinPurpose } from './lib';
import { m } from './messages';

const FORM_ID = 'pin-form';

const DESCRIPTION = {
  signin: m.pinDescriptionSignin,
  approval: m.pinDescriptionApproval,
  both: m.pinDescriptionBoth,
  none: m.pinDescriptionNone,
} as const;

export function PinDialog({ user, open, onClose }: { user: User; open: boolean; onClose: () => void }) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [visible, setVisible] = useState(false);
  const [edited, setEdited] = useState(false);
  const [refused, setRefused] = useState<UserAdminError | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);

  const hasPin = Boolean(user.pinHash);
  const purpose = pinPurpose(user.role);
  const invalid = !isValidPin(pin);
  const fieldError =
    refused && adminErrorField(refused) === 'pin'
      ? tr(adminErrorMessage(refused))
      : edited && invalid
        ? tr(pin === '' ? common.required : adminErrorMessage('invalid_pin'))
        : undefined;
  const formError = refused && adminErrorField(refused) !== 'pin' ? tr(adminErrorMessage(refused)) : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setEdited(true);
    if (invalid) return;
    const result = setUserPin(user.id, pin);
    if (!result.ok) return setRefused(result.error);
    toast.success(tr(m.pinSaved, { name: L(user) }));
    onClose();
  };

  const clear = () => {
    setConfirmingClear(false);
    const result = setUserPin(user.id, null);
    if (!result.ok) return setRefused(result.error);
    toast.success(tr(m.pinCleared, { name: L(user) }));
    onClose();
  };

  const clearMessage =
    purpose === 'approval'
      ? tr(m.clearPinBodyApproval)
      : purpose === 'both'
        ? `${tr(m.clearPinBodySignin)} ${tr(m.clearPinBodyApproval)}`
        : tr(m.clearPinBodySignin);
  const ToggleIcon = visible ? EyeOff : Eye;
  const toggleLabel = tr(visible ? m.hidePin : m.showPin);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={tr(hasPin ? m.pinTitleChange : m.pinTitleSet, { name: L(user) })}
        description={tr(DESCRIPTION[purpose])}
        footer={
          <>
            {hasPin ? (
              <Button variant="danger" className="me-auto" onClick={() => setConfirmingClear(true)} data-testid="pin-clear">
                {tr(m.clearPin)}
              </Button>
            ) : null}
            <Button onClick={onClose}>{tr(common.cancel)}</Button>
            <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="pin-submit">
              {tr(m.savePin)}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {formError ? <Alert tone="bad">{formError}</Alert> : null}
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
            <Badge tone={hasPin ? 'good' : 'neutral'} icon={KeyRound}>
              {tr(hasPin ? m.pinSet : m.pinNotSet)}
            </Badge>
            <span>{tr(hasPin ? m.pinCurrentlySet : m.pinCurrentlyNone)}</span>
          </p>
          <Field label={tr(m.newPin)} required hint={tr(m.pinDigitsHint)} error={fieldError}>
            <Input
              type={visible ? 'text' : 'password'}
              ltr
              inputMode="numeric"
              value={pin}
              onChange={(event) => {
                setPin(event.target.value.replace(/\D/g, '').slice(0, 4));
                setEdited(true);
                setRefused(null);
              }}
              maxLength={4}
              autoComplete="off"
              autoFocus
              placeholder="••••"
              className="sm:max-w-48"
              data-testid="pin-input"
              trailing={
                <button
                  type="button"
                  onClick={() => setVisible((current) => !current)}
                  aria-label={toggleLabel}
                  aria-pressed={visible}
                  title={toggleLabel}
                  className={cn(
                    'grid shrink-0 place-items-center rounded-md text-ink-3 transition-[color,background-color,border-color] hover:bg-sunken hover:text-ink',
                    ADORNMENT_BUTTON.md,
                  )}
                >
                  <ToggleIcon className="size-4" aria-hidden="true" />
                </button>
              }
            />
          </Field>
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmingClear}
        tone="danger"
        title={tr(m.clearPinTitle, { name: L(user) })}
        message={clearMessage}
        confirmLabel={tr(m.clearPin)}
        onCancel={() => setConfirmingClear(false)}
        onConfirm={clear}
      />
    </>
  );
}
