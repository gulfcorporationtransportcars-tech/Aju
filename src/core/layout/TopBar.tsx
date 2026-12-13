/**
 * Workspace top bar: navigation button, department, sector switcher
 * (super-admin), live Oman clock, language, theme and the account menu.
 */
import { Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { isSuperAdmin, type User } from '../auth';
import { useI18n } from '../i18n';
import { useMediaQuery } from '../lib/hooks';
import type { WorkspaceMeta } from '../sectors';
import { cn, IconButton, LanguageToggle, LiveClock, ThemeToggle } from '../ui';
import { m, workspaceLabel } from './messages';
import { SectorSwitcher } from './SectorSwitcher';
import { UserMenu } from './UserMenu';

export interface TopBarProps {
  meta: WorkspaceMeta;
  user: User;
  /** The rail is docked beside the content (desktop, not a fullscreen route). */
  railDocked: boolean;
  railCollapsed: boolean;
  /** Id of the docked rail element, for `aria-controls`. */
  railId: string;
  drawerOpen: boolean;
  /** Slim bar for fullscreen routes. */
  slim: boolean;
  onToggleRail: () => void;
  onOpenDrawer: () => void;
  onSignOut: () => void;
  onSwitchUser: () => void;
}

export function TopBar({ meta, user, railDocked, railCollapsed, railId, drawerOpen, slim, onToggleRail, onOpenDrawer, onSignOut, onSwitchUser }: TopBarProps) {
  const { tr, L, lang } = useI18n();
  const roomy = useMediaQuery('(min-width: 1280px)');
  const phone = !useMediaQuery('(min-width: 640px)');
  const DepartmentIcon = meta.icon;
  const superAdmin = isSuperAdmin(user);
  const department = workspaceLabel(meta, lang);
  // The portal's full name does not fit a phone bar beside the sector switcher: it goes by its short form there.
  const label = phone && meta.id === 'group' ? tr(m.portalShort) : department;
  return (
    <header className={cn('no-print flex shrink-0 items-center gap-1 border-b border-line bg-surface px-2 sm:gap-2 sm:px-4', slim ? 'h-12' : 'h-14')}>
      {railDocked ? (
        <IconButton
          data-testid="rail-toggle"
          icon={railCollapsed ? PanelLeftOpen : PanelLeftClose}
          flipIcon
          label={tr(railCollapsed ? m.expandNav : m.collapseNav)}
          aria-expanded={!railCollapsed}
          aria-controls={railId}
          onClick={onToggleRail}
        />
      ) : (
        <IconButton data-testid="nav-menu-button" icon={Menu} label={tr(m.openNav)} aria-haspopup="dialog" aria-expanded={drawerOpen} onClick={onOpenDrawer} />
      )}

      <div className="flex min-w-0 flex-1 items-center gap-2 ps-1">
        {/* On a phone the sector switcher takes the icon's room, so the department name is not cut short. */}
        <DepartmentIcon className={cn('size-[18px] shrink-0 text-accent-ink', superAdmin && 'max-sm:hidden')} aria-hidden="true" />
        <p data-testid="topbar-department" title={department} className="truncate text-[15px] font-semibold text-ink">
          {label}
        </p>
      </div>

      {superAdmin ? <SectorSwitcher current={meta.id} userName={L(user)} /> : null}
      <LiveClock showDate={roomy} dateVariant="medium" className="mx-1 sm:mx-2" />
      {/* Under 640px the two toggles live at the foot of the navigation drawer. */}
      <LanguageToggle className="max-sm:hidden" />
      <ThemeToggle className="max-sm:hidden" />
      {/* The expanded rail already names the user at its foot. */}
      <UserMenu user={user} onSignOut={onSignOut} onSwitchUser={onSwitchUser} showIdentity={!railDocked || railCollapsed} />
    </header>
  );
}
