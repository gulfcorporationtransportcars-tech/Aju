/**
 * The navigation rail: company wordmark, department, role-filtered navigation,
 * the system-status pill and the signed-in user. An architectural column on
 * its own rail surface (obsidian in the dark theme, white in the light one).
 * The same component fills the desktop sidebar (optionally collapsed to icons)
 * and the slide-in drawer on small screens.
 *
 * The current page is marked with a soft gold wash, a gold icon and a 2px gold
 * indicator bar on the item's leading edge. The department keeps its quiet
 * identity marker (the `sector` tint) on its icon chip only.
 */
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ROLES, type User } from '../auth';
import { COMPANY } from '../company';
import { useI18n } from '../i18n';
import { useStorageProblem } from '../lib/persist';
import { isServerMode } from '../server/mode';
import type { WorkspaceMeta } from '../sectors';
import { Avatar, BrandMark, cn, CompanyWordmark } from '../ui';
import { groupNav } from './access';
import { joinPath } from './context';
import { m, sectorCodesLabel, workspaceLabel } from './messages';
import type { WorkspaceNavItem } from './types';

const RAIL_FOCUS = 'focus-visible:outline-(--focus)';

export interface RailProps {
  meta: WorkspaceMeta;
  /** Navigation items the signed-in user may see, in display order. */
  items: readonly WorkspaceNavItem[];
  /** The item the current page belongs to. */
  active: WorkspaceNavItem | undefined;
  user: User;
  homePath: string;
  /** Icons only (desktop). */
  collapsed?: boolean;
  /** Control shown beside the wordmark (the drawer's close button). */
  headerAction?: ReactNode;
  /** Extra controls above the user block (the drawer's language and theme toggles). */
  tools?: ReactNode;
  /** Called when a link of the rail is followed (the drawer closes at once, before the page has loaded). */
  onNavigate?: () => void;
}

export function Rail({ meta, items, active, user, homePath, collapsed = false, headerAction, tools, onNavigate }: RailProps) {
  const { tr, L, lang } = useI18n();
  const sectionId = useId();
  const DepartmentIcon = meta.icon;
  const department = workspaceLabel(meta, lang);
  const codes = sectorCodesLabel(meta, lang);
  const userName = L(user);
  const role = tr(ROLES[user.role].label);

  return (
    <div className="flex h-full min-h-0 flex-col border-e border-rail-line bg-rail text-rail-ink">
      <div className={cn('flex h-16 shrink-0 items-center gap-2', collapsed ? 'justify-center px-2' : 'ps-5 pe-2')}>
        <Link to={homePath} onClick={onNavigate} aria-label={L(COMPANY)} title={collapsed ? L(COMPANY) : undefined} className={cn('flex min-w-0 flex-1 items-center rounded-md', collapsed && 'flex-none', RAIL_FOCUS)}>
          {collapsed ? <BrandMark size={28} /> : <CompanyWordmark compact className="text-rail-ink" />}
        </Link>
        {headerAction}
      </div>

      <div className={cn('shrink-0', collapsed ? 'px-2 pb-2' : 'px-3 pb-2')}>
        <div className={cn('flex items-center gap-3 rounded-lg border border-rail-line bg-rail-raised/60', collapsed ? 'justify-center p-1.5' : 'px-3 py-2.5')}>
          {/* The department's quiet identity marker: a muted tint of its own colour, never the gold. */}
          <span
            title={collapsed ? tr(meta.name) : undefined}
            className="grid size-9 shrink-0 place-items-center rounded-md bg-sector-soft text-sector ring-1 ring-sector/25 ring-inset"
          >
            <DepartmentIcon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </span>
          {collapsed ? (
            <span className="sr-only">{tr(meta.name)}</span>
          ) : (
            <div className="min-w-0">
              <p className="font-display text-[13px] leading-snug font-semibold text-rail-ink">{tr(meta.name)}</p>
              {codes ? <p className="micro-label mt-0.5 text-rail-ink-2">{codes}</p> : null}
            </div>
          )}
        </div>
      </div>

      <nav aria-label={tr(m.navigation, { department })} className={cn('scrollbar-thin min-h-0 flex-1 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-3')}>
        {groupNav(items).map((group, index) => {
          const headingId = `${sectionId}section-${index}`;
          return (
            <div key={group.key} role={group.section ? 'group' : undefined} aria-labelledby={group.section ? headingId : undefined}>
              {group.section ? (
                <p
                  id={headingId}
                  className={cn(collapsed ? 'sr-only' : 'micro-label px-3 pt-5 pb-2 text-rail-ink-2 dark:text-rail-ink-2/80', index === 0 && !collapsed && 'pt-2')}
                >
                  {tr(group.section)}
                </p>
              ) : null}
              {group.section && collapsed && index > 0 ? <div className="mx-2 my-2 h-px bg-rail-line" aria-hidden="true" /> : null}
              <ul className={collapsed ? 'space-y-1.5' : 'space-y-0.5'}>
                {group.items.map((item) => (
                  <RailItem key={item.to} item={item} to={joinPath(meta.basePath, item.to)} active={item === active} collapsed={collapsed} onNavigate={onNavigate} />
                ))}
              </ul>
            </div>
          );
        })}
      </nav>

      <SystemStatus collapsed={collapsed} />

      {tools ? <div className="flex shrink-0 items-center justify-between gap-1 border-t border-rail-line px-3 py-2">{tools}</div> : null}

      <div
        title={collapsed ? `${userName} (${role})` : undefined}
        className={cn('flex shrink-0 items-center gap-3', collapsed ? 'justify-center px-2 pt-1 pb-4' : 'px-5 pt-1 pb-4')}
      >
        <Avatar name={userName} />
        {collapsed ? (
          <span className="sr-only">{tr(m.signedInAs, { name: userName, role })}</span>
        ) : (
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-rail-ink">{userName}</p>
            <p className="truncate text-xs text-rail-ink-2">{role}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function RailItem({ item, to, active, collapsed, onNavigate }: { item: WorkspaceNavItem; to: string; active: boolean; collapsed: boolean; onNavigate?: () => void }) {
  const { tr } = useI18n();
  const label = tr(item.label);
  const Icon = item.icon;
  return (
    <li>
      <Link
        to={to}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={cn(
          'group/item relative flex items-center rounded-md text-[13.5px] transition-[color,background-color] duration-150',
          RAIL_FOCUS,
          collapsed ? 'mx-auto size-10 justify-center' : 'min-h-10 gap-3 px-3 py-2',
          active
            ? // A soft gold wash, and a 2px gold indicator bar on the leading edge.
              'bg-accent-soft font-medium text-rail-ink before:absolute before:inset-y-2.5 before:-start-px before:w-0.5 before:rounded-full before:bg-accent'
            : 'text-rail-ink-2 hover:bg-rail-raised hover:text-rail-ink',
        )}
      >
        <Icon className={cn('size-[18px] shrink-0', active ? 'text-accent-ink' : 'opacity-80 group-hover/item:opacity-100')} strokeWidth={1.75} aria-hidden="true" />
        <span className={collapsed ? 'sr-only' : 'min-w-0 flex-1 leading-5'}>{label}</span>
        {item.badge ? <RailBadge badge={item.badge} active={active} collapsed={collapsed} /> : null}
      </Link>
    </li>
  );
}

/** Its own component so a `badge` function may use hooks (store selectors) safely. */
function RailBadge({ badge, active, collapsed }: { badge: NonNullable<WorkspaceNavItem['badge']>; active: boolean; collapsed: boolean }) {
  const value = badge();
  if (value === null || value === undefined || value === '' || value === 0) return null;
  if (collapsed) {
    return (
      <span
        className={cn(
          'num absolute -end-1 -top-1 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold ring-2 ring-rail',
          'bg-accent text-accent-fg',
        )}
      >
        {value}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'num min-w-5 shrink-0 rounded-full px-1.5 text-center text-[11px] leading-5 font-medium',
        active ? 'bg-accent text-accent-fg' : 'border border-rail-line bg-rail-raised text-rail-ink',
      )}
    >
      {value}
    </span>
  );
}

/**
 * The system-status pill: whether this device is keeping what is entered. A calm emerald dot
 * while everything is saved; amber or crimson while the browser refuses (the strip under the
 * top bar explains what to do). Collapsed, it is a dot with the words as its tooltip.
 */
function SystemStatus({ collapsed }: { collapsed: boolean }) {
  const { tr } = useI18n();
  const problem = useStorageProblem();
  const label = tr(
    problem === 'full'
      ? m.statusFull
      : problem === 'offline'
        ? m.statusOffline
        : problem === 'unavailable'
          ? m.statusOff
          : isServerMode()
            ? m.statusServer
            : m.statusSaved,
  );
  const dot = problem === 'full' || problem === 'offline' ? 'bg-bad' : problem === 'unavailable' ? 'bg-warn' : 'bg-good';
  return (
    <div data-testid="system-status" data-problem={problem ?? 'none'} className={cn('shrink-0 border-t border-rail-line pt-3', collapsed ? 'flex justify-center px-2 pb-3' : 'px-4 pb-3')}>
      <p
        title={collapsed ? label : undefined}
        className={cn(
          'flex items-center gap-2 rounded-full border border-rail-line text-[11.5px] leading-4 text-rail-ink-2',
          collapsed ? 'size-8 justify-center' : 'w-full px-3 py-1.5',
        )}
      >
        <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full ring-[3px] ring-current/10', dot)} />
        <span className={collapsed ? 'sr-only' : 'min-w-0 truncate'}>{label}</span>
      </p>
    </div>
  );
}
