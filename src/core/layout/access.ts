/**
 * Pure routing + access rules of the shell: which route a path lands on, which
 * navigation item is current, and where "home" is for a given user.
 */
import { matchRoutes, type RouteObject } from 'react-router-dom';
import { hasRole, type User } from '../auth';
import type { Role } from '../auth/roles';
import { normalizeRelative } from './context';
import type { WorkspaceNavItem, WorkspaceRoute } from './types';

type Actor = Pick<User, 'role'>;

/** Route objects for react-router's own ranking, each carrying its `WorkspaceRoute` as `handle`. */
export function toRouteObjects(routes: readonly WorkspaceRoute[]): RouteObject[] {
  return routes.map((route): RouteObject => {
    const path = normalizeRelative(route.path);
    return path === '' ? { index: true, handle: route } : { path, handle: route };
  });
}

/** The workspace route a relative path lands on (same ranking as `<Routes>`), if any. */
export function findRoute(routeObjects: RouteObject[], relative: string): WorkspaceRoute | undefined {
  const matches = matchRoutes(routeObjects, { pathname: `/${normalizeRelative(relative)}` });
  return matches?.[matches.length - 1]?.route.handle as WorkspaceRoute | undefined;
}

const isStaticPath = (path: string) => !/[:*]/.test(path);

/** May this user open the page a relative path leads to? */
function canOpen(user: Actor, routeObjects: RouteObject[], relative: string): boolean {
  const route = findRoute(routeObjects, relative);
  return route !== undefined && hasRole(user, route.roles);
}

/**
 * The relative path the workspace root opens for this user:
 *  1. the role's `homeByRole` entry, when it leads to a page the user may open;
 *  2. the workspace home (`''`), when the user is allowed on it;
 *  3. the first navigation item — failing that, the first plain route — the user may open.
 * `null` when the user has no page at all in this workspace.
 */
export function resolveHome(
  user: Actor,
  nav: readonly WorkspaceNavItem[],
  routeObjects: RouteObject[],
  homeByRole?: Partial<Record<Role, string>>,
): string | null {
  const preferred = homeByRole?.[user.role];
  if (preferred !== undefined) {
    const home = normalizeRelative(preferred);
    if (home !== '' && canOpen(user, routeObjects, home)) return home;
  }
  if (canOpen(user, routeObjects, '')) return '';
  for (const item of nav) {
    const to = normalizeRelative(item.to);
    if (to !== '' && hasRole(user, item.roles) && canOpen(user, routeObjects, to)) return to;
  }
  for (const object of routeObjects) {
    const route = object.handle as WorkspaceRoute;
    const path = normalizeRelative(route.path);
    if (path !== '' && isStaticPath(path) && hasRole(user, route.roles)) return path;
  }
  return null;
}

/**
 * The navigation item the current page belongs to: an exact match, or the item
 * whose path is the longest prefix of the current one (`trips` for `trips/42`).
 * The home item (`''`) is current only on the home page itself.
 */
export function activeNavItem<T extends Pick<WorkspaceNavItem, 'to'>>(items: readonly T[], relative: string): T | undefined {
  const current = normalizeRelative(relative).toLowerCase();
  let best: T | undefined;
  let bestLength = -1;
  for (const item of items) {
    const to = normalizeRelative(item.to).toLowerCase();
    const matches = to === '' ? current === '' : current === to || current.startsWith(`${to}/`);
    if (matches && to.length > bestLength) {
      best = item;
      bestLength = to.length;
    }
  }
  return best;
}

/** Navigation items in display order, grouped under their section heading (unlabelled items first as they appear). */
export function groupNav<T extends Pick<WorkspaceNavItem, 'section'>>(items: readonly T[]): { key: string; section: T['section']; items: T[] }[] {
  const groups: { key: string; section: T['section']; items: T[] }[] = [];
  for (const item of items) {
    const key = item.section ? `${item.section.en}|${item.section.ar}` : '';
    let group = groups.find((candidate) => candidate.key === key);
    if (!group) {
      group = { key, section: item.section, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}
