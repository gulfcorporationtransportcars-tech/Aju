/** A department as an icon + label chip in that department's own accent colour. */
import { useI18n } from '@/core/i18n';
import { Badge, cn } from '@/core/ui';
import { departmentIcon, departmentLabel, type DepartmentId } from './departments';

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
