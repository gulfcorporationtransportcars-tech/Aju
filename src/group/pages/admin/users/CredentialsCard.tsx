/**
 * Sign-in details shown once, right after an account is created or its
 * password is reset: passwords are stored hashed, so this is the only moment
 * the administrator can copy them for the employee.
 */
import { KeyRound } from 'lucide-react';
import { ROLES, type User } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { WORKSPACES } from '@/core/sectors';
import { KeyValue } from '@/core/ui';
import { CopyButton } from '../shared/CopyButton';
import { m } from './messages';

export interface CredentialsCardProps {
  user: User;
  password: string;
  pin?: string;
}

export function CredentialsCard({ user, password, pin }: CredentialsCardProps) {
  const { tr, L } = useI18n();
  const workspace = WORKSPACES[user.workspace];
  const loginUrl = `${window.location.origin}${workspace.loginPath}`;
  const role = tr(ROLES[user.role].label);

  const details = [
    `${tr(common.name)}: ${L(user)}`,
    `${tr(common.role)}: ${role}`,
    `${tr(m.employeeId)}: ${user.employeeId}`,
    `${tr(m.password)}: ${password}`,
    ...(pin ? [`${tr(m.pin)}: ${pin}`] : []),
    `${tr(m.signInAt)}: ${loginUrl}`,
  ].join('\n');

  return (
    <section className="rounded-lg border border-line bg-canvas p-4" data-testid="credentials-card">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink">
            <KeyRound className="size-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink">{tr(m.handoverTitle)}</h3>
            <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.handoverBody)}</p>
          </div>
        </div>
        <CopyButton value={details} label={tr(m.copyDetails)}>
          {tr(m.copyDetails)}
        </CopyButton>
      </header>
      <KeyValue
        className="mt-3"
        columns={1}
        dense
        items={[
          { label: tr(common.name), value: <span className="font-medium">{L(user)}</span> },
          { label: tr(m.employeeId), value: <span className="num font-medium">{user.employeeId}</span> },
          {
            label: tr(m.password),
            value: (
              <span className="inline-flex items-center gap-1.5">
                <span className="num font-medium select-all" data-testid="credentials-password">
                  {password}
                </span>
                <CopyButton value={password} label={tr(m.copyPassword)} />
              </span>
            ),
          },
          ...(pin ? [{ label: tr(m.pin), value: <span className="num font-medium">{pin}</span> }] : []),
          { label: tr(m.signInAt), value: <span className="num break-all whitespace-normal">{loginUrl}</span> },
        ]}
      />
    </section>
  );
}
