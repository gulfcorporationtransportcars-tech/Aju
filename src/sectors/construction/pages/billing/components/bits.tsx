/** Small display pieces shared by the progress-billing screens: status badges, signed amounts, project cells and filters. */
import { Link } from 'react-router-dom';
import { ClockAlert } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import type { Baisa } from '@/core/types';
import { Badge, Select, cn } from '@/core/ui';
import {
  ipcStatusLabels,
  projectStatusLabels,
  variationStatusLabels,
  type IpcStatus,
  type Project,
  type ProjectStatus,
  type VariationStatus,
} from '@/sectors/construction/data';
import {
  IPC_STATUS_ICON,
  IPC_STATUS_TONE,
  PROJECT_STATUS_ICON,
  PROJECT_STATUS_TONE,
  RELEASE_STAGE_ICON,
  RELEASE_STAGE_TONE,
  VARIATION_STATUS_ICON,
  VARIATION_STATUS_TONE,
  formatPct,
  signOf,
  type ReleaseStage,
} from '../lib';
import { m } from '../messages';

export function IpcStatusBadge({ status, size }: { status: IpcStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={IPC_STATUS_TONE[status]} icon={IPC_STATUS_ICON[status]} size={size}>
      {tr(ipcStatusLabels[status])}
    </Badge>
  );
}

export function ProjectStatusBadge({ status, size }: { status: ProjectStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={PROJECT_STATUS_TONE[status]} icon={PROJECT_STATUS_ICON[status]} size={size}>
      {tr(projectStatusLabels[status])}
    </Badge>
  );
}

/** "12 days overdue" beside a certificate that is past its due date with a balance. */
export function OverdueBadge({ days, size }: { days: string; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone="bad" icon={ClockAlert} size={size}>
      {tr(m.overdueBy, { days })}
    </Badge>
  );
}

export function VariationStatusBadge({ status, size }: { status: VariationStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={VARIATION_STATUS_TONE[status]} icon={VARIATION_STATUS_ICON[status]} size={size}>
      {tr(variationStatusLabels[status])}
    </Badge>
  );
}

const STAGE_LABEL = {
  released: m.stageReleased,
  due: m.stageDue,
  scheduled: m.stageScheduled,
  pending: m.stagePending,
} as const;

export function ReleaseStageBadge({ stage, size }: { stage: ReleaseStage; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={RELEASE_STAGE_TONE[stage]} icon={RELEASE_STAGE_ICON[stage]} size={size}>
      {tr(STAGE_LABEL[stage])}
    </Badge>
  );
}

/**
 * An amount that carries its direction: `+2,850.000` for an addition, `−420.000` for an omission or a deduction.
 * The sign is typographic and the figure reads left to right in both languages.
 */
export function SignedAmount({
  value,
  currency = false,
  strong = false,
  showPlus = true,
  className,
}: {
  value: Baisa;
  /** Append the currency label (`OMR` / `ر.ع.`). */
  currency?: boolean;
  strong?: boolean;
  /** Print `+` on positive amounts (default); pass `false` for deduction columns where only `−` matters. */
  showPlus?: boolean;
  className?: string;
}) {
  const { amount, money } = useI18n();
  const sign = signOf(value);
  const figure = currency ? money(Math.abs(value)) : amount(Math.abs(value));
  return (
    <span className={cn('num whitespace-nowrap', strong && 'font-semibold', className)}>
      {sign === '+' && !showPlus ? '' : sign}
      {figure}
    </span>
  );
}

/** A percentage that reads left to right inside text of either direction. */
export function Pct({ value, className }: { value: number; className?: string }) {
  return <span className={cn('num', className)}>{formatPct(value)}</span>;
}

/** Project name over its code; the name links to the project file. */
export function ProjectCell({ project, className }: { project: Project; className?: string }) {
  const { L } = useI18n();
  const { path } = useWorkspace();
  return (
    <span className={cn('flex max-w-56 min-w-36 flex-col', className)}>
      <Link to={path(`projects/${project.id}`)} className="w-fit hover:text-accent-ink hover:underline">
        {L(project)}
      </Link>
      <span className="num self-start text-xs text-ink-2">{project.code}</span>
    </span>
  );
}

/** "All projects" or one project — the filter every register of this module carries (bound to `?project=`). */
export function ProjectFilter({
  projects,
  value,
  onChange,
  className,
}: {
  projects: readonly Project[];
  value: string | null;
  onChange: (projectId: string | null) => void;
  className?: string;
}) {
  const { tr, L } = useI18n();
  return (
    <Select
      aria-label={tr(m.projectFilter)}
      className={cn('w-full sm:w-80', className)}
      value={value ?? ''}
      onChange={(next) => onChange(next || null)}
      options={[
        { value: '', label: tr(m.allProjects) },
        ...projects.map((project) => ({ value: project.id, label: `${L(project)} (${project.code})` })),
      ]}
    />
  );
}
