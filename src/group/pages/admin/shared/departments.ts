/**
 * Departments as the administration screens name them: the three sectors, the
 * group management (the owner's own "department") and `system` for audit
 * entries written with nobody signed in.
 */
import { Cog, type LucideIcon } from 'lucide-react';
import { WORKSPACES } from '@/core/sectors';
import type { Msg, WorkspaceId } from '@/core/types';

export type DepartmentId = WorkspaceId | 'system';

/** Display order everywhere on the administration screens. */
export const DEPARTMENTS: readonly WorkspaceId[] = ['group', 'logistics', 'construction', 'restaurant'];
export const AUDIT_DEPARTMENTS: readonly DepartmentId[] = [...DEPARTMENTS, 'system'];

const GROUP_LABEL: Msg = { en: 'Group management', ar: 'إدارة المجموعة' };
const SYSTEM_LABEL: Msg = { en: 'System', ar: 'النظام' };

export function isWorkspaceId(value: string | null | undefined): value is WorkspaceId {
  return value !== null && value !== undefined && (DEPARTMENTS as readonly string[]).includes(value);
}

export function isDepartmentId(value: string | null | undefined): value is DepartmentId {
  return value === 'system' || isWorkspaceId(value);
}

/** Short department name: "Logistics", "Materials & Construction", "Group management". */
export function departmentLabel(id: DepartmentId): Msg {
  if (id === 'system') return SYSTEM_LABEL;
  if (id === 'group') return GROUP_LABEL;
  return WORKSPACES[id].shortName;
}

/** Full registered name of the workspace a user signs in to. */
export function workspaceName(id: WorkspaceId): Msg {
  return WORKSPACES[id].name;
}

export function departmentIcon(id: DepartmentId): LucideIcon {
  return id === 'system' ? Cog : WORKSPACES[id].icon;
}
