/** Shell context: which workspace a page is rendered in, and how to build links inside it. */
import { createContext, useContext } from 'react';
import type { WorkspaceMeta } from '../sectors';

export interface WorkspaceApi {
  workspace: WorkspaceMeta;
  basePath: string;
  /** Absolute path of a workspace-relative one: `path('trips/42')` → `/logistics/trips/42`; `path('')` → the base. */
  path: (relative: string) => string;
}

export interface ShellContextValue {
  api: WorkspaceApi;
  /** Where "home" is for the signed-in user (their role's landing page in this workspace). */
  homePath: string;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

/** Trim the slashes a relative workspace path may carry: `'/trips/'` → `'trips'`. */
export function normalizeRelative(relative: string): string {
  return relative.replace(/^\/+|\/+$/g, '');
}

export function joinPath(basePath: string, relative: string): string {
  const rest = normalizeRelative(relative);
  return rest ? `${basePath}/${rest}` : basePath;
}

/** The workspace the current page belongs to. Only available inside `<WorkspaceShell>`. */
export function useWorkspace(): WorkspaceApi {
  const context = useContext(ShellContext);
  if (!context) throw new Error('useWorkspace() must be called inside <WorkspaceShell>.');
  return context.api;
}
