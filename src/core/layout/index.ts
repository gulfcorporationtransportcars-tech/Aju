/**
 * Workspace shell — the frame every sector module and the group portal render
 * inside. See docs/ARCHITECTURE.md §4 for the module contract.
 *
 * ```tsx
 * const nav: WorkspaceNavItem[] = [{ to: '', label: m.dashboard, icon: LayoutDashboard }];
 * const routes: WorkspaceRoute[] = [{ path: '', element: <DashboardPage /> }];
 * export default function LogisticsApp() {
 *   return <WorkspaceShell workspace="logistics" nav={nav} routes={routes} homeByRole={{ dispatcher: 'trips' }} />;
 * }
 * ```
 */
export type { WorkspaceNavItem, WorkspaceRoute, WorkspaceShellProps } from './types';
export { WorkspaceShell } from './WorkspaceShell';
export { useWorkspace } from './context';
export { AccessDenied } from './AccessDenied';
