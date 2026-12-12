/** Top-bar account menu: who is signed in, sign out and (demo mode) reset the demo data. */
import { useState } from 'react';
import { ChevronDown, LogOut, RotateCcw } from 'lucide-react';
import { DEMO_MODE, ROLES, type User } from '../auth';
import { useI18n } from '../i18n';
import { common } from '../i18n/common';
import { resetDemoData } from '../lib/persist';
import { Avatar, buttonClasses, cn, ConfirmDialog, DropdownMenu, type MenuItem } from '../ui';
import { m } from './messages';

const noop = () => {};

export interface UserMenuProps {
  user: User;
  onSignOut: () => void;
}

export function UserMenu({ user, onSignOut }: UserMenuProps) {
  const { tr, L } = useI18n();
  const [confirmingReset, setConfirmingReset] = useState(false);
  const name = L(user);
  const role = tr(ROLES[user.role].label);

  // The first three rows identify the account; they are read-only.
  const items: MenuItem[] = [
    { id: 'name', label: name, disabled: true, onSelect: noop },
    { id: 'role', label: role, disabled: true, onSelect: noop },
    { id: 'employee-id', label: tr(m.employeeId), hint: user.employeeId, disabled: true, onSelect: noop },
    { separator: true },
    { id: 'reset-demo', label: tr(m.resetDemo), icon: RotateCcw, hidden: !DEMO_MODE, onSelect: () => setConfirmingReset(true) },
    { id: 'sign-out', label: tr(common.signOut), icon: LogOut, onSelect: onSignOut },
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
            <span className="hidden min-w-0 text-start xl:block">
              <span className="block max-w-44 truncate text-[13px] leading-4 font-medium text-ink">{name}</span>
              <span className="block max-w-44 truncate text-xs leading-4 text-ink-3">{role}</span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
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
