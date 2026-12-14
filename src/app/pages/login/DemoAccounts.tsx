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
 * One label + value pair of an account's credentials.
 * Narrow list: every pair is a row of one label | value grid. Wide list
 * (`@lg`): what is typed together (Employee ID, password, PIN) shares the
 * first line in fixed cells, so the pairs start at the same place for every
 * account, and the email takes the second line.
 */
function Credential({ label, cell, wrap = false, children }: { label: string; cell: string; wrap?: boolean; children: ReactNode }) {
  return (
    <div className={cn('contents @lg:flex @lg:min-w-0 @lg:items-baseline @lg:gap-1.5', cell)}>
      <dt className="text-ink-3">{label}</dt>
      <dd className={cn('num min-w-0 justify-self-start font-medium text-ink select-all', wrap && 'whitespace-normal [overflow-wrap:anywhere]')}>{children}</dd>
    </div>
  );
}

/** An email address that may break after the "@" where the list is too narrow for it (the copied text is unchanged). */
function Email({ address }: { address: string }) {
  const at = address.indexOf('@');
  if (at < 0) return <>{address}</>;
  return (
    <>
      {address.slice(0, at + 1)}
      <wbr />
      {address.slice(at + 1)}
    </>
  );
}

const CELL = {
  employeeId: '@lg:col-start-1 @lg:row-start-1',
  password: '@lg:col-start-2 @lg:row-start-1',
  pin: '@lg:col-start-3 @lg:row-start-1',
  email: '@lg:col-span-3 @lg:row-start-2',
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
    <Panel title={tr(m.demoTitle)} subtitle={tr(pinMode ? m.demoHintPin : m.demoHintPassword)} padding="none" className={cn('@container bg-surface/40 shadow-none backdrop-blur-sm', className)}>
      <ul data-testid="demo-accounts" className="divide-y divide-line">
        {accounts.map((account) => {
          const name = L(account);
          const visitor = ROLES[account.role].workspace !== workspace;
          return (
            <li key={account.employeeId} className="px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-52 @md:basis-40">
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
              <dl className="mt-2.5 grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 text-[13px] @lg:grid-cols-[9rem_12.5rem_minmax(0,1fr)] @lg:gap-x-3">
                <Credential label={tr(m.employeeId)} cell={CELL.employeeId}>
                  {account.employeeId}
                </Credential>
                <Credential label={tr(common.email)} cell={CELL.email} wrap>
                  <Email address={account.email} />
                </Credential>
                <Credential label={tr(m.password)} cell={CELL.password}>
                  {account.password}
                </Credential>
                {account.pin && !pinMode ? (
                  <Credential label={tr(m.pin)} cell={CELL.pin}>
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
