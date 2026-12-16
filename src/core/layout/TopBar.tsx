/**
 * Workspace top bar — slim and frosted: navigation button, the breadcrumb
 * (department › page), sector switcher (super-admin), live Oman clock,
 * language, theme and the account menu.
 */
import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { isSuperAdmin, type User } from '../auth';
import { useI18n } from '../i18n';
import { useMediaQuery } from '../lib/hooks';
import type { WorkspaceMeta } from '../sectors';
import { cn, IconButton, LanguageToggle, LiveClock, ThemeToggle } from '../ui';
import { DemoBadge } from './DemoBadge';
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
  /** The current page's name, shown after the department in the breadcrumb (omitted on the department's home). */
  page?: string;
  onToggleRail: () => void;
  onOpenDrawer: () => void;
  onSignOut: () => void;
  onSwitchUser: () => void;
}

export function TopBar({ meta, user, railDocked, railCollapsed, railId, drawerOpen, slim, page, onToggleRail, onOpenDrawer, onSignOut, onSwitchUser }: TopBarProps) {
  const { tr, L, lang } = useI18n();
  const roomy = useMediaQuery('(min-width: 1280px)');
  const phone = !useMediaQuery('(min-width: 640px)');
  const DepartmentIcon = meta.icon;
  const superAdmin = isSuperAdmin(user);
  const department = workspaceLabel(meta, lang);
  // The portal's full name does not fit a phone bar beside the sector switcher: it goes by its short form there.
  const label = phone && meta.id === 'group' ? tr(m.portalShort) : department;
  return (
    <header className={cn('glass no-print relative z-20 flex shrink-0 items-center gap-1 border-b border-line px-2 sm:gap-2 sm:px-5', slim ? 'h-12' : 'h-14')}>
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

      {/* Breadcrumb: department › page. On a phone the page name gives way to the department. */}
      <div className="flex min-w-0 flex-1 items-center gap-2 ps-1">
        {/* On a phone the sector switcher takes the icon's room, so the department name is not cut short. */}
        <span className={cn('grid size-7 shrink-0 place-items-center rounded-md bg-sector-soft text-sector', superAdmin && 'max-sm:hidden')}>
          <DepartmentIcon className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <p
          data-testid="topbar-department"
          title={department}
          className={cn('truncate text-[14px] font-semibold text-ink', page && 'max-md:text-[15px] md:max-w-[22rem] md:font-medium md:text-ink-2')}
        >
          {label}
        </p>
        {page ? (
          <>
            <ChevronRight className="rtl-flip size-3.5 shrink-0 text-ink-3 max-md:hidden" aria-hidden="true" />
            <p className="truncate text-[14px] font-semibold text-ink max-md:hidden">{page}</p>
          </>
        ) : null}
        <DemoBadge />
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
