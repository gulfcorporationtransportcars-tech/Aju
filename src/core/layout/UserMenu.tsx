/** Top-bar account menu: who is signed in, switch user, sign out and (demo mode) reset the demo data. */
import { useState } from 'react';
import { ChevronDown, LogOut, RotateCcw, UsersRound } from 'lucide-react';
import { DEMO_MODE, isSuperAdmin, ROLES, type User } from '../auth';
import { useI18n } from '../i18n';
import { common } from '../i18n/common';
import { resetDemoData } from '../lib/persist';
import { isServerMode } from '../server/mode';
import { Avatar, buttonClasses, cn, ConfirmDialog, DropdownMenu, type MenuItem } from '../ui';
import { m } from './messages';

export interface UserMenuProps {
  user: User;
  onSignOut: () => void;
  /**
   * Opens the department's sign-in screen so another person can take over this
   * window without signing anyone out elsewhere (a second till, the kitchen display).
   */
  onSwitchUser?: () => void;
  /**
   * Show the name and role beside the avatar on wide screens. Off while the
   * docked rail already shows them, so the same name is not on screen twice.
   */
  showIdentity?: boolean;
}

export function UserMenu({ user, onSignOut, onSwitchUser, showIdentity = true }: UserMenuProps) {
  const { tr, L } = useI18n();
  const [confirmingReset, setConfirmingReset] = useState(false);
  const name = L(user);
  const role = tr(ROLES[user.role].label);

  const items: MenuItem[] = [
    {
      id: 'identity',
      header: (
        <div data-testid="user-menu-identity" className="min-w-48">
          <p className="text-sm font-semibold text-ink">{name}</p>
          <p className="text-[13px] text-ink-2">{role}</p>
          <p className="mt-1.5 flex items-baseline justify-between gap-4 text-[13px] text-ink-2">
            <span>{tr(m.employeeId)}</span>
            <span className="num font-medium text-ink">{user.employeeId}</span>
          </p>
        </div>
      ),
    },
    { separator: true },
    { id: 'switch-user', label: tr(m.switchUser), icon: UsersRound, hidden: !onSwitchUser, testId: 'user-menu-switch-user', onSelect: () => onSwitchUser?.() },
    { id: 'reset-demo', label: tr(m.resetDemo), icon: RotateCcw, hidden: !DEMO_MODE || (isServerMode() && !isSuperAdmin(user)), testId: 'user-menu-reset-demo', onSelect: () => setConfirmingReset(true) },
    { id: 'sign-out', label: tr(common.signOut), icon: LogOut, flipIcon: true, testId: 'user-menu-sign-out', onSelect: onSignOut },
  ];

  return (
    <>
      <DropdownMenu
        label={tr(m.accountMenu)}
        align="end"
        trigger={
          <button
            type="button"
            data-testid="user-menu"
            aria-label={`${tr(m.accountMenu)}: ${name}`}
            className={cn(buttonClasses({ variant: 'ghost' }), 'h-10 shrink-0 gap-2 px-1.5')}
          >
            <Avatar name={name} size="sm" />
            {showIdentity ? (
              <span className="hidden min-w-0 text-start xl:block">
                <span className="block max-w-44 truncate text-[13px] leading-4 font-medium text-ink">{name}</span>
                <span className="block max-w-44 truncate text-xs leading-4 text-ink-3">{role}</span>
              </span>
            ) : null}
            {/* On a phone the avatar alone is the button: the bar needs the room for the department name. */}
            <ChevronDown className="size-4 shrink-0 text-ink-3 max-sm:hidden" aria-hidden="true" />
          </button>
        }
        items={items}
      />
      <ConfirmDialog
        open={confirmingReset}
        tone="danger"
        title={tr(m.resetDemoTitle)}
        message={tr(m.resetDemoMessage)}
        confirmLabel={tr(m.resetDemo)}
        onConfirm={() => resetDemoData()}
        onCancel={() => setConfirmingReset(false)}
      />
    </>
  );
}
