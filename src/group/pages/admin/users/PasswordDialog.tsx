/** Reset a user's password; the new password is shown once so it can be handed over. */
import { useState, type FormEvent, type MouseEvent } from 'react';
import { CircleCheck } from 'lucide-react';
import { adminResetPassword, isWeakPassword, type User, type UserAdminError } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, Modal } from '@/core/ui';
import { CredentialsCard } from './CredentialsCard';
import { adminErrorField, adminErrorMessage } from './lib';
import { m } from './messages';
import { PasswordField } from './PasswordField';
import { useClickGuard } from './useClickGuard';

const FORM_ID = 'password-reset-form';

export function PasswordDialog({ user, open, onClose }: { user: User; open: boolean; onClose: () => void }) {
  const { tr, L } = useI18n();
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [edited, setEdited] = useState(false);
  const [refused, setRefused] = useState<UserAdminError | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const confirmation = useClickGuard();

  const tooShort = isWeakPassword(password);
  const fieldError =
    refused && adminErrorField(refused) === 'password'
      ? tr(adminErrorMessage(refused))
      : edited && tooShort
        ? tr(password === '' ? common.required : adminErrorMessage('weak_password'))
        : undefined;
  const formError = refused && adminErrorField(refused) !== 'password' ? tr(adminErrorMessage(refused)) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setEdited(true);
    if (tooShort || pending) return;
    setPending(true);
    const result = await adminResetPassword(user.id, password);
    setPending(false);
    if (!result.ok) return setRefused(result.error);
    // The dialog itself confirms and shows the new password once. Its "Done" takes the place of the submit
    // button, so the rest of a double click is ignored: it must not dismiss the password unread.
    confirmation.arm();
    setDone(true);
  };

  if (done) {
    const finish = (event?: MouseEvent) => {
      if (confirmation.accepts(event)) onClose();
    };
    return (
      <Modal
        open={open}
        onClose={() => finish()}
        title={tr(m.passwordResetDone)}
        footer={
          <Button variant="primary" onClick={finish} data-testid="password-done">
            {tr(common.done)}
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <Alert tone="good" icon={CircleCheck}>
            {tr(m.passwordReset, { name: L(user) })}
          </Alert>
          <CredentialsCard user={user} password={password} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!pending}
      title={tr(m.resetTitle, { name: L(user) })}
      description={tr(m.resetDescription)}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {tr(common.cancel)}
          </Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={tooShort} loading={pending} data-testid="password-submit">
            {tr(m.resetPassword)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        {formError ? <Alert tone="bad">{formError}</Alert> : null}
        <PasswordField
          label={tr(m.newPassword)}
          value={password}
          onChange={(value) => {
            setPassword(value);
            setEdited(true);
            setRefused(null);
          }}
          visible={visible}
          onVisibleChange={setVisible}
          error={fieldError}
          autoFocus
        />
      </form>
    </Modal>
  );
}
