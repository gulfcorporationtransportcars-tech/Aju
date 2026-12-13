/** A department as an icon + label chip in that department's own accent colour. */
import { useI18n } from '@/core/i18n';
import { Badge, cn } from '@/core/ui';
import type { WorkspaceId } from '@/core/types';
import { departmentIcon, departmentLabel, workspaceName, type DepartmentId } from './departments';

export interface DepartmentChipProps {
  department: DepartmentId;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * `data-sector` re-tints the accent tokens for whatever sits inside, so the
 * chip wears the department's colour without naming one.
 */
export function DepartmentChip({ department, size = 'md', className }: DepartmentChipProps) {
  const { tr } = useI18n();
  const label = tr(departmentLabel(department));
  if (department === 'system') {
    return (
      <Badge tone="neutral" icon={departmentIcon(department)} size={size} className={className}>
        {label}
      </Badge>
    );
  }
  return (
    <span data-sector={department} className={cn('inline-flex max-w-full align-middle', className)}>
      <Badge tone="accent" icon={departmentIcon(department)} size={size}>
        {label}
      </Badge>
    </span>
  );
}

/** A workspace by its full registered name, led by its icon in the department's accent colour. */
export function WorkspaceName({ workspace, className }: { workspace: WorkspaceId; className?: string }) {
  const { tr } = useI18n();
  const Icon = departmentIcon(workspace);
  return (
    <span data-sector={workspace} className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink">
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
      <span className="min-w-0 text-ink">{tr(workspaceName(workspace))}</span>
    </span>
  );
}
