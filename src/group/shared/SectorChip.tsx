/** A workspace's identity wherever the portal names one: its icon on its own accent, then its name. Shared by the finance and administration screens. */
import { useI18n } from '@/core/i18n';
import { WORKSPACES } from '@/core/sectors';
import type { WorkspaceId } from '@/core/types';
import { cn } from '@/core/ui';

export interface SectorChipProps {
  sector: WorkspaceId;
  /** `full` = registered name, `short` = short name (default), `icon` = icon only (the name stays for screen readers). */
  label?: 'full' | 'short' | 'icon';
  /** Replace the registered name (e.g. "Group total" on a totals row). */
  name?: string;
  /** Second line under the name (sector codes, a note). */
  caption?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function SectorChip({ sector, label = 'short', name: override, caption, size = 'md', className }: SectorChipProps) {
  const { tr } = useI18n();
  const workspace = WORKSPACES[sector];
  const Icon = workspace.icon;
  const name = override ?? tr(label === 'full' ? workspace.name : workspace.shortName);
  return (
    <span data-sector={sector} className={cn('inline-flex min-w-0 items-center align-middle', size === 'sm' ? 'gap-1.5' : 'gap-2.5', className)}>
      <span className={cn('grid shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink', size === 'sm' ? 'size-5' : 'size-8')}>
        <Icon className={size === 'sm' ? 'size-3.5' : 'size-[18px]'} aria-hidden="true" />
      </span>
      {label === 'icon' ? (
        <span className="sr-only">{name}</span>
      ) : (
        <span className="min-w-0">
          <span className={cn('block text-ink', size === 'sm' ? 'text-[13px]' : 'text-sm font-medium')}>{name}</span>
          {caption ? <span className="block text-xs text-ink-2">{caption}</span> : null}
        </span>
      )}
    </span>
  );
}
