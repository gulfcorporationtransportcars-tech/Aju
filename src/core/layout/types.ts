/** Public contract between a workspace module (sector or group portal) and the shell. */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '../auth/roles';
import type { Msg, WorkspaceId } from '../types';

export interface WorkspaceNavItem {
  /** Path relative to the workspace base; `''` is the workspace home. */
  to: string;
  label: Msg;
  icon: LucideIcon;
  /** Omitted → every role of the department. */
  roles?: readonly Role[];
  /** Optional group heading in the sidebar (items with the same section are grouped). */
  section?: Msg;
  /** Optional live count; called during render, so it may use hooks. */
  badge?: () => number | string | null | undefined;
}

export interface WorkspaceRoute {
  /** react-router path relative to the base: `''`, `'trips'`, `'trips/:id'`. */
  path: string;
  element: ReactNode;
  roles?: readonly Role[];
  /** No sidebar and no page padding (POS, KDS): a slim top bar with a menu button remains. */
  fullscreen?: boolean;
}

export interface WorkspaceShellProps {
  workspace: WorkspaceId;
  nav: readonly WorkspaceNavItem[];
  routes: readonly WorkspaceRoute[];
  /** Role → relative path to open instead of `''` (e.g. `{ cashier: 'pos', chef: 'kds' }`). */
  homeByRole?: Partial<Record<Role, string>>;
}
