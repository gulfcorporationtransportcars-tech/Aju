/**
 * Demo accounts of one department (shown only in demo mode): every credential
 * is visible and selectable, and "Use this account" fills the sign-in form.
 *
 * The list is a reference beside the sign-in form, not a second form: it sits
 * on the page canvas rather than on a white surface, and its credentials line
 * up in the same columns for every account. The layout follows the width of
 * the list itself (container queries), not of the screen.
 */
import { useMemo, type ReactNode } from 'react';
import { DEMO_ACCOUNTS, ROLES, type DemoAccount } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { WorkspaceId } from '@/core/types';
import { Button, cn, Panel } from '@/core/ui';
import { m } from './messages';

/** The department's own accounts, then the Group Owner (who can sign in anywhere). */
export function demoAccountsFor(workspace: WorkspaceId): DemoAccount[] {
  const own = DEMO_ACCOUNTS.filter((account) => ROLES[account.role].workspace === workspace);
  const owners = DEMO_ACCOUNTS.filter((account) => account.role === 'super_admin' && !own.includes(account));
  return [...own, ...owners];
}

/**
 * One label + value pair of the credentials grid.
 * Narrow list: a row of its own. Wide list (`@lg`): `place` puts it in the
 * fixed two-line arrangement — what is typed together (Employee ID, password,
 * PIN) on the first line, the email on the second.
 */
function Credential({ label, place, children }: { label: string; place: { label: string; value: string }; children: ReactNode }) {
  return (
    <>
      <dt className={cn('text-ink-3', place.label)}>{label}</dt>
      <dd className={cn('num justify-self-start font-medium text-ink select-all', place.value)}>{children}</dd>
    </>
  );
}

const PLACE = {
  employeeId: { label: '@lg:col-start-1 @lg:row-start-1', value: '@lg:col-start-2 @lg:row-start-1' },
  password: { label: '@lg:col-start-3 @lg:row-start-1', value: '@lg:col-start-4 @lg:row-start-1' },
  pin: { label: '@lg:col-start-5 @lg:row-start-1', value: '@lg:col-start-6 @lg:row-start-1' },
  email: { label: '@lg:col-start-1 @lg:row-start-2', value: '@lg:col-start-2 @lg:col-end-7 @lg:row-start-2' },
} as const;

export interface DemoAccountsProps {
  workspace: WorkspaceId;
  /** On the PIN pad each account's PIN is shown large, ready to key in. */
  pinMode: boolean;
  onUse: (account: DemoAccount) => void;
  className?: string;
}

export function DemoAccounts({ workspace, pinMode, onUse, className }: DemoAccountsProps) {
  const { tr, L } = useI18n();
  const accounts = useMemo(() => demoAccountsFor(workspace), [workspace]);
  return (
    <Panel title={tr(m.demoTitle)} subtitle={tr(pinMode ? m.demoHintPin : m.demoHintPassword)} padding="none" className={cn('@container bg-transparent', className)}>
      <ul data-testid="demo-accounts" className="divide-y divide-line">
        {accounts.map((account) => {
          const name = L(account);
          const visitor = ROLES[account.role].workspace !== workspace;
          return (
            <li key={account.employeeId} className="px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-sm leading-snug font-semibold text-ink">{tr(ROLES[account.role].label)}</p>
                  <p className="text-[13px] text-ink-2">{name}</p>
                </div>
                <div className="flex items-center gap-2.5">
                  {pinMode && account.pin ? (
                    <p className="flex h-8 items-baseline gap-2 rounded-md border border-line bg-surface px-2.5 text-ink">
                      <span className="text-xs font-medium text-ink-2">{tr(m.pin)}</span>
                      <span data-testid={`demo-pin-${account.employeeId}`} className="num text-xl leading-[1.875rem] font-semibold select-all">
                        {account.pin}
                      </span>
                    </p>
                  ) : null}
                  <Button size="sm" data-testid={`demo-use-${account.employeeId}`} aria-label={`${tr(m.useAccount)}: ${name}`} onClick={() => onUse(account)}>
                    {tr(m.useAccount)}
                  </Button>
                </div>
              </div>
              <dl
                className={cn(
                  'mt-2.5 grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 text-[13px]',
                  '@lg:grid-cols-[max-content_5rem_max-content_8rem_max-content_minmax(0,1fr)] @lg:gap-x-2',
                )}
              >
                <Credential label={tr(m.employeeId)} place={PLACE.employeeId}>
                  {account.employeeId}
                </Credential>
                <Credential label={tr(common.email)} place={PLACE.email}>
                  {account.email}
                </Credential>
                <Credential label={tr(m.password)} place={PLACE.password}>
                  {account.password}
                </Credential>
                {account.pin && !pinMode ? (
                  <Credential label={tr(m.pin)} place={PLACE.pin}>
                    {account.pin}
                  </Credential>
                ) : null}
              </dl>
              {visitor ? <p className="mt-1.5 text-[13px] text-ink-3">{tr(m.everyDepartment)}</p> : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
