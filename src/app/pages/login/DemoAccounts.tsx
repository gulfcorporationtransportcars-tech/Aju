/**
 * Demo accounts of one department (shown only in demo mode): every credential
 * is visible and selectable, and "Use this account" fills the sign-in form.
 */
import { useMemo, type ReactNode } from 'react';
import { DEMO_ACCOUNTS, ROLES, type DemoAccount } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { WorkspaceId } from '@/core/types';
import { Button, Panel } from '@/core/ui';
import { m } from './messages';

/** The department's own accounts, then the Group Owner (who can sign in anywhere). */
export function demoAccountsFor(workspace: WorkspaceId): DemoAccount[] {
  const own = DEMO_ACCOUNTS.filter((account) => ROLES[account.role].workspace === workspace);
  const owners = DEMO_ACCOUNTS.filter((account) => account.role === 'super_admin' && !own.includes(account));
  return [...own, ...owners];
}

function Credential({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents sm:flex sm:items-baseline sm:gap-1.5">
      <dt className="text-ink-3">{label}</dt>
      <dd className="num justify-self-start font-medium text-ink select-all">{children}</dd>
    </div>
  );
}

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
    <Panel title={tr(m.demoTitle)} subtitle={tr(pinMode ? m.demoHintPin : m.demoHintPassword)} padding="none" className={className}>
      <ul data-testid="demo-accounts" className="divide-y divide-line">
        {accounts.map((account) => {
          const name = L(account);
          const visitor = ROLES[account.role].workspace !== workspace;
          return (
            <li key={account.employeeId} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-36">
                  <p className="text-sm leading-snug font-semibold text-ink">{tr(ROLES[account.role].label)}</p>
                  <p className="text-sm text-ink-2">{name}</p>
                </div>
                <div className="flex items-center gap-2.5">
                  {pinMode && account.pin ? (
                    <p className="flex h-8 items-baseline gap-2 rounded-md bg-sunken px-2.5 text-ink">
                      <span className="text-xs font-medium text-ink-2">{tr(m.pin)}</span>
                      <span data-testid={`demo-pin-${account.employeeId}`} className="num text-xl leading-8 font-semibold select-all">
                        {account.pin}
                      </span>
                    </p>
                  ) : null}
                  <Button size="sm" data-testid={`demo-use-${account.employeeId}`} aria-label={`${tr(m.useAccount)}: ${name}`} onClick={() => onUse(account)}>
                    {tr(m.useAccount)}
                  </Button>
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 text-[13px] sm:flex sm:flex-wrap sm:gap-x-5">
                <Credential label={tr(m.employeeId)}>{account.employeeId}</Credential>
                <Credential label={tr(common.email)}>{account.email}</Credential>
                <Credential label={tr(m.password)}>{account.password}</Credential>
                {account.pin && !pinMode ? <Credential label={tr(m.pin)}>{account.pin}</Credential> : null}
              </dl>
              {visitor ? <p className="mt-1 text-[13px] text-ink-3">{tr(m.everyDepartment)}</p> : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
