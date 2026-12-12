/**
 * The navigation rail: company wordmark, department, role-filtered navigation
 * and the signed-in user. Always deep indigo, in both themes. The same
 * component fills the desktop sidebar (optionally collapsed to icons) and the
 * slide-in drawer on small screens.
 *
 * The current page is marked with the accent's soft / ink pair
 * (`bg-accent-soft text-accent-ink`), which stays legible on the indigo in
 * both themes and for every department, the group's own indigo included,
 * plus a solid accent marker on the item's leading edge.
 */
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ROLES, type User } from '../auth';
import { COMPANY } from '../company';
import { useI18n } from '../i18n';
import type { WorkspaceMeta } from '../sectors';
import { Avatar, BrandMark, cn, CompanyWordmark } from '../ui';
import { groupNav } from './access';
import { joinPath } from './context';
import { m, sectorCodesLabel, workspaceLabel } from './messages';
import type { WorkspaceNavItem } from './types';

const RAIL_FOCUS = 'focus-visible:outline-rail-ink';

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
    <div className="flex h-full min-h-0 flex-col bg-rail text-rail-ink">
      <div className={cn('flex h-14 shrink-0 items-center gap-2 border-b border-rail-line', collapsed ? 'justify-center px-2' : 'ps-4 pe-2')}>
        <Link to={homePath} onClick={onNavigate} aria-label={L(COMPANY)} title={collapsed ? L(COMPANY) : undefined} className={cn('flex min-w-0 flex-1 items-center rounded-md', collapsed && 'flex-none', RAIL_FOCUS)}>
          {collapsed ? <BrandMark size={28} /> : <CompanyWordmark compact className="text-rail-ink" />}
        </Link>
        {headerAction}
      </div>

      <div className={cn('flex shrink-0 items-center gap-3 border-b border-rail-line', collapsed ? 'justify-center px-2 py-3' : 'px-4 py-3.5')}>
        {/* The department's sign colour, as on its landing card. The hairline keeps the tile visible where the accent is the rail's own indigo (group portal). */}
        <span
          title={collapsed ? tr(meta.name) : undefined}
          className="grid size-9 shrink-0 place-items-center rounded-md bg-accent text-accent-fg ring-1 ring-rail-line ring-inset"
        >
          <DepartmentIcon className="size-5" aria-hidden="true" />
        </span>
        {collapsed ? (
          <span className="sr-only">{tr(meta.name)}</span>
        ) : (
          <div className="min-w-0">
            <p className="text-sm leading-snug font-semibold text-rail-ink">{tr(meta.name)}</p>
            {codes ? <p className="mt-0.5 text-xs text-rail-ink-2">{codes}</p> : null}
          </div>
        )}
      </div>

      <nav aria-label={tr(m.navigation, { department })} className={cn('scrollbar-thin min-h-0 flex-1 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-3')}>
        {groupNav(items).map((group, index) => {
          const headingId = `${sectionId}section-${index}`;
          return (
            <div key={group.key} role={group.section ? 'group' : undefined} aria-labelledby={group.section ? headingId : undefined}>
              {group.section ? (
                <p
                  id={headingId}
                  className={cn(collapsed ? 'sr-only' : 'px-3 pt-4 pb-1.5 text-xs font-medium text-rail-ink-2', index === 0 && !collapsed && 'pt-1')}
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

      {tools ? <div className="flex shrink-0 items-center justify-between gap-1 border-t border-rail-line px-3 py-2">{tools}</div> : null}

      <div
        title={collapsed ? `${userName} (${role})` : undefined}
        className={cn('flex shrink-0 items-center gap-3 border-t border-rail-line', collapsed ? 'justify-center px-2 py-3' : 'px-4 py-3')}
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
          'relative flex items-center rounded-md text-sm transition-colors',
          RAIL_FOCUS,
          collapsed ? 'mx-auto size-10 justify-center' : 'min-h-10 gap-3 px-3 py-2',
          active
            ? // The tint alone is faint on the dark-theme rail, so the current page also carries a solid accent marker on its leading edge.
              'bg-accent-soft font-semibold text-accent-ink before:absolute before:inset-y-2 before:start-0 before:w-[3px] before:rounded-full before:bg-accent'
            : 'text-rail-ink-2 hover:bg-rail-raised hover:text-rail-ink',
        )}
      >
        <Icon className="size-[18px] shrink-0" aria-hidden="true" />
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
          active ? 'bg-accent text-accent-fg' : 'bg-accent-soft text-accent-ink',
        )}
      >
        {value}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'num min-w-5 shrink-0 rounded-full px-1.5 text-center text-xs leading-5 font-medium',
        active ? 'bg-accent text-accent-fg' : 'bg-rail-raised text-rail-ink',
      )}
    >
      {value}
    </span>
  );
}
