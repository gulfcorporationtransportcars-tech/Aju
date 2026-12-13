/**
 * Route manifest of the administration module of the Group Executive Portal:
 * users, audit log and settings. Every route is super-admin only — the shell
 * already keeps department staff out of `/group`.
 */
import { lazy, useMemo } from 'react';
import { useAuditEntries } from '@/core/audit';
import type { WorkspaceRoute } from '@/core/layout';
import { useNow } from '@/core/lib/hooks';
import { failedSignInsSince } from './audit/lib';

const UsersPage = lazy(() => import('./users/UsersPage'));
const AuditPage = lazy(() => import('./audit/AuditPage'));
const SettingsPage = lazy(() => import('./settings/SettingsPage'));

export const routes: WorkspaceRoute[] = [
  { path: 'users', element: <UsersPage />, roles: ['super_admin'] },
  { path: 'audit', element: <AuditPage />, roles: ['super_admin'] },
  { path: 'settings', element: <SettingsPage />, roles: ['super_admin'] },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Sidebar badge of "Audit log": failed sign-in attempts in the last 24 hours. */
export function useAuditBadge(): number {
  const entries = useAuditEntries();
  // The window slides with the clock, so the badge clears itself a day after the last attempt.
  const now = useNow(5 * 60_000);
  return useMemo(() => failedSignInsSince(entries, now - DAY_MS), [entries, now]);
}
