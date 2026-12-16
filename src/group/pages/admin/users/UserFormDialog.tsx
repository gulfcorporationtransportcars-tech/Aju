/**
 * Add a user, or edit an existing one (names, email, role, branch, phone).
 * After an account is added the dialog shows its sign-in details once, so the
 * administrator can hand them over.
 */
import { useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { CircleCheck, Eye, EyeOff, UserPlus } from 'lucide-react';
import { adminCreateUser, adminUpdateUser, ROLES, useAuth, useCurrentUser, type Role, type User, type UserAdminError } from '@/core/auth';
import { BRANCHES } from '@/core/company';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Msg } from '@/core/types';
import { ADORNMENT_BUTTON, Alert, BilingualInput, Button, cn, Combobox, Field, Input, Modal, Select, useToast } from '@/core/ui';
import { WorkspaceName } from '../shared/DepartmentChip';
import { departmentLabel, workspaceName } from '../shared/departments';
import { CredentialsCard } from './CredentialsCard';
import {
  adminErrorField,
  adminErrorMessage,
  defaultBranchFor,
  isRole,
  latinDigits,
  pinInput,
  pinOffered,
  pinPurpose,
  protectionOf,
  rolesByDepartment,
  suggestEmployeeId,
  validateUserForm,
  type UserFormField,
  type UserFormValues,
} from './lib';
import { m } from './messages';
import { PasswordField } from './PasswordField';
import { useClickGuard } from './useClickGuard';

const FORM_ID = 'user-form';

const PIN_HINT = { signin: m.pinHintSignin, approval: m.pinHintApproval, both: m.pinHintBoth, none: m.pinHintSignin } as const;

function initialValues(user: User | undefined): UserFormValues {
  return {
    employeeId: user?.employeeId ?? '',
    email: user?.email ?? '',
    name_ar: user?.name_ar ?? '',
    name_en: user?.name_en ?? '',
    role: user?.role ?? null,
    branchId: user?.branchId ?? BRANCHES[0]!.id,
    phone: user?.phone ?? '',
    password: '',
    pin: '',
  };
}

interface Created {
  user: User;
  password: string;
  pin?: string;
}

export interface UserFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** The user to edit; omit to add a new one. */
  user?: User;
}

export function UserFormDialog({ open, onClose, user }: UserFormDialogProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const users = useAuth((state) => state.users);
  const me = useCurrentUser();
  const mode = user ? 'edit' : 'create';

  const [values, setValues] = useState<UserFormValues>(() => initialValues(user));
  const [edited, setEdited] = useState<ReadonlySet<UserFormField>>(() => new Set());
  const [refused, setRefused] = useState<UserAdminError | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [pinVisible, setPinVisible] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [pending, setPending] = useState(false);
  const confirmation = useClickGuard();

  const roleOptions = useMemo(
    () =>
      rolesByDepartment().flatMap(({ workspace, roles }) =>
        roles.map((role) => ({ value: role, label: tr(ROLES[role].label), hint: tr(departmentLabel(workspace)) })),
      ),
    [tr],
  );
  const branchOptions = useMemo(() => BRANCHES.map((branch) => ({ value: branch.id, label: L(branch) })), [L]);

  const errors = useMemo(() => validateUserForm(values, { mode, users, editingId: user?.id }), [values, mode, users, user?.id]);
  const refusedField = refused ? adminErrorField(refused) : null;
  /** A refusal from the store wins; a format error shows once the field has been edited. */
  const errorOf = (field: UserFormField): string | undefined => {
    if (refused && refusedField === field) return tr(adminErrorMessage(refused));
    const message: Msg | undefined = edited.has(field) ? errors[field] : undefined;
    return message ? tr(message) : undefined;
  };

  const touch = (field: UserFormField) => {
    setEdited((current) => (current.has(field) ? current : new Set(current).add(field)));
    if (refused && (refusedField === field || refusedField === null)) setRefused(null);
  };
  const change = (field: UserFormField, patch: Partial<UserFormValues>) => {
    setValues((current) => ({ ...current, ...patch }));
    touch(field);
  };

  const changeRole = (value: string | null) => {
    const role: Role | null = isRole(value) ? value : null;
    setValues((current) => {
      const next: UserFormValues = { ...current, role };
      if (role && mode === 'create') {
        // Follow the role until the administrator has typed their own values.
        if (!edited.has('employeeId')) next.employeeId = suggestEmployeeId(users, ROLES[role].workspace);
        if (!edited.has('branchId')) next.branchId = defaultBranchFor(role);
        if (!pinOffered(role)) next.pin = '';
      }
      return next;
    });
    touch('role');
  };

  const protection = user ? protectionOf(user, me?.id, users) : null;
  const role = values.role;
  const showPin = mode === 'create' && role !== null && pinOffered(role);
  const departmentChanged = user !== undefined && role !== null && ROLES[role].workspace !== user.workspace;

  const patch = useMemo(() => {
    if (!user) return null;
    const next: Parameters<typeof adminUpdateUser>[1] = {};
    if (values.name_ar.trim() !== user.name_ar) next.name_ar = values.name_ar.trim();
    if (values.name_en.trim() !== user.name_en) next.name_en = values.name_en.trim();
    if (values.email.trim().toLowerCase() !== user.email.toLowerCase()) next.email = values.email.trim();
    if (values.role && values.role !== user.role) next.role = values.role;
    if (values.branchId !== user.branchId) next.branchId = values.branchId;
    const phone = latinDigits(values.phone).trim();
    if (phone !== (user.phone ?? '')) next.phone = phone;
    return next;
  }, [user, values]);
  const dirty = patch === null || Object.keys(patch).length > 0;
  const valid = Object.keys(errors).length === 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (!valid || !values.role) {
      setEdited(new Set<UserFormField>(['employeeId', 'email', 'name', 'role', 'branchId', 'phone', 'password', 'pin']));
      return;
    }
    if (user && patch) {
      setPending(true);
      const result = await adminUpdateUser(user.id, patch);
      setPending(false);
      if (!result.ok) return setRefused(result.error);
      toast.success(tr(m.userUpdated), { description: L(result.value) });
      onClose();
      return;
    }
    const phone = latinDigits(values.phone).trim();
    const pin = showPin ? values.pin : '';
    setPending(true);
    const result = await adminCreateUser({
      employeeId: values.employeeId.trim(),
      email: values.email.trim(),
      name_ar: values.name_ar.trim(),
      name_en: values.name_en.trim(),
      role: values.role,
      password: values.password,
      branchId: values.branchId,
      ...(phone ? { phone } : {}),
      ...(pin ? { pin } : {}),
    });
    setPending(false);
    if (!result.ok) return setRefused(result.error);
    // The dialog turns into the confirmation with the one-time sign-in details. Its "Done" sits where "Add user"
    // was, so the rest of a double click is ignored (it must not dismiss the details unread), and a toast
    // (shown at the top while a dialog is open) leaves a trace of the new account on screen in any case.
    confirmation.arm();
    setCreated({ user: result.value, password: values.password, ...(pin ? { pin } : {}) });
    toast.success(tr(m.userAddedToast, { id: ltr(result.value.employeeId) }), { description: L(result.value) });
  };

  const done = (event?: MouseEvent) => {
    if (confirmation.accepts(event)) onClose();
  };

  const addAnother = (event: MouseEvent) => {
    if (!confirmation.accepts(event)) return;
    setValues(initialValues(undefined));
    setEdited(new Set());
    setRefused(null);
    setPasswordVisible(false);
    setPinVisible(false);
    setCreated(null);
  };

  if (created) {
    return (
      <Modal
        open={open}
        // A shorter confirmation can put the backdrop under the pointer: the second click must not close it either.
        onClose={() => done()}
        size="lg"
        title={tr(m.userAdded)}
        footer={
          <>
            <Button icon={UserPlus} onClick={addAnother} data-testid="user-form-add-another">
              {tr(m.addAnother)}
            </Button>
            <Button variant="primary" onClick={done} data-testid="user-form-done">
              {tr(common.done)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Alert tone="good" icon={CircleCheck}>
            {tr(m.userAddedDetail, { name: L(created.user), department: tr(workspaceName(created.user.workspace)) })}
          </Alert>
          <CredentialsCard user={created.user} password={created.password} pin={created.pin} />
        </div>
      </Modal>
    );
  }

  const PinToggleIcon = pinVisible ? EyeOff : Eye;
  const formRefusal = refused && refusedField === null ? tr(adminErrorMessage(refused)) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!pending}
      size="lg"
      title={user ? tr(m.editTitle, { name: L(user) }) : tr(m.addTitle)}
      description={user ? <span className="num">{user.employeeId}</span> : tr(m.addDescription)}
      footer={
        <>
          {user && !dirty ? <p className="me-auto text-[13px] text-ink-2">{tr(m.noChanges)}</p> : null}
          <Button onClick={onClose} disabled={pending}>
            {tr(common.cancel)}
          </Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={!valid || !dirty} loading={pending} data-testid="user-form-submit">
            {user ? tr(common.saveChanges) : tr(m.addUser)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={(event) => void submit(event)} noValidate className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
        {formRefusal ? (
          <Alert tone="bad" className="sm:col-span-2">
            {formRefusal}
          </Alert>
        ) : null}
        {user && protection ? (
          <Alert tone="info" title={tr(m.protectedTitle)} className="sm:col-span-2">
            {tr(protection === 'self' ? m.roleLockedSelf : m.roleLockedLastAdmin)}
          </Alert>
        ) : null}

        <BilingualInput
          className="sm:col-span-2"
          label={tr(m.fullName)}
          required
          value={{ ar: values.name_ar, en: values.name_en }}
          onChange={(name) => change('name', { name_ar: name.ar, name_en: name.en })}
          error={errorOf('name')}
        />

        <Field label={tr(common.role)} required hint={user && protection ? undefined : tr(m.roleHint)} error={errorOf('role')}>
          <Combobox
            options={roleOptions}
            value={role}
            onChange={changeRole}
            placeholder={tr(m.rolePlaceholder)}
            disabled={Boolean(user && protection)}
          />
        </Field>
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-sm font-medium text-ink">{tr(m.signsInTo)}</p>
          <div className="flex min-h-9 flex-wrap items-center gap-2 text-sm text-ink-2" data-testid="user-form-department">
            {role ? (
              <WorkspaceName workspace={ROLES[role].workspace} />
            ) : (
              <span className="text-ink-3">—</span>
            )}
          </div>
        </div>
        {departmentChanged && user && role ? (
          <Alert tone="warn" className="sm:col-span-2">
            {tr(m.roleChangeNote, {
              name: L(user),
              from: tr(workspaceName(user.workspace)),
              to: tr(workspaceName(ROLES[role].workspace)),
            })}
          </Alert>
        ) : null}

        <Field
          label={tr(m.employeeId)}
          required={!user}
          hint={user ? tr(m.employeeIdFixed) : tr(m.employeeIdHint)}
          error={user ? undefined : errorOf('employeeId')}
        >
          <Input
            ltr
            value={values.employeeId}
            onChange={(event) => change('employeeId', { employeeId: event.target.value.toUpperCase() })}
            disabled={Boolean(user)}
            maxLength={16}
            autoComplete="off"
            spellCheck={false}
            placeholder="LG-1005"
          />
        </Field>
        <Field label={tr(common.email)} required hint={tr(m.emailHint)} error={errorOf('email')}>
          <Input
            type="email"
            ltr
            value={values.email}
            onChange={(event) => change('email', { email: event.target.value })}
            autoComplete="off"
            spellCheck={false}
            placeholder="name@darwas.om"
          />
        </Field>

        <Field label={tr(common.branch)} required error={errorOf('branchId')}>
          <Select value={values.branchId} onChange={(branchId) => change('branchId', { branchId })} options={branchOptions} />
        </Field>
        <Field label={tr(m.phoneOptional)} error={errorOf('phone')}>
          <Input
            type="tel"
            ltr
            value={values.phone}
            onChange={(event) => change('phone', { phone: latinDigits(event.target.value) })}
            autoComplete="off"
            placeholder="+968 9123 4567"
          />
        </Field>

        {mode === 'create' ? (
          <PasswordField
            label={tr(m.initialPassword)}
            value={values.password}
            onChange={(password) => change('password', { password })}
            visible={passwordVisible}
            onVisibleChange={setPasswordVisible}
            error={errorOf('password')}
            className={showPin ? undefined : 'sm:col-span-2'}
          />
        ) : null}
        {showPin && role ? (
          <Field label={tr(m.pinOptional)} hint={tr(PIN_HINT[pinPurpose(role)])} error={errorOf('pin')}>
            <Input
              type={pinVisible ? 'text' : 'password'}
              ltr
              inputMode="numeric"
              value={values.pin}
              onChange={(event) => change('pin', { pin: pinInput(event.target.value) })}
              maxLength={4}
              autoComplete="off"
              placeholder="••••"
              data-testid="user-form-pin"
              trailing={
                <button
                  type="button"
                  onClick={() => setPinVisible((current) => !current)}
                  aria-label={tr(pinVisible ? m.hidePin : m.showPin)}
                  aria-pressed={pinVisible}
                  title={tr(pinVisible ? m.hidePin : m.showPin)}
                  className={cn(
                    'grid shrink-0 place-items-center rounded-md text-ink-3 transition-[color,background-color,border-color] hover:bg-sunken hover:text-ink',
                    ADORNMENT_BUTTON.md,
                  )}
                >
                  <PinToggleIcon className="size-4" aria-hidden="true" />
                </button>
              }
            />
          </Field>
        ) : null}
      </form>
    </Modal>
  );
}
