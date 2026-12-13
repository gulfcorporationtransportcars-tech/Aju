/** Small display pieces shared by the project and requisition screens: status badges, quantities, cost bars. */
import { Clock, Flag } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, ProgressBar, cn, type Tone } from '@/core/ui';
import {
  budgetAlertLabels,
  projectStatusLabels,
  requisitionStatusLabels,
  unitLabels,
  type BudgetAlertKind,
  type Project,
  type ProjectStatus,
  type RequisitionStatus,
  type Unit,
} from '@/sectors/construction/data';
import { useDayCount } from '../hooks';
import {
  ALERT_ICON,
  ALERT_TONE,
  PROJECT_STATUS_ICON,
  PROJECT_STATUS_TONE,
  REQUISITION_STATUS_ICON,
  REQUISITION_STATUS_TONE,
  WITHIN_BUDGET_ICON,
  formatPct,
  formatQty,
} from '../lib';
import { m } from '../messages';

export function ProjectStatusBadge({ status, size }: { status: ProjectStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={PROJECT_STATUS_TONE[status]} icon={PROJECT_STATUS_ICON[status]} size={size}>
      {tr(projectStatusLabels[status])}
    </Badge>
  );
}

export function RequisitionStatusBadge({ status, size }: { status: RequisitionStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={REQUISITION_STATUS_TONE[status]} icon={REQUISITION_STATUS_ICON[status]} size={size}>
      {tr(requisitionStatusLabels[status])}
    </Badge>
  );
}

/** The data layer's budget alert of an item or project; `null` reads "Within budget". */
export function BudgetAlertBadge({ kind, size }: { kind: BudgetAlertKind | null; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  if (!kind) {
    return (
      <Badge tone="good" icon={WITHIN_BUDGET_ICON} size={size}>
        {tr(m.withinBudget)}
      </Badge>
    );
  }
  return (
    <Badge tone={ALERT_TONE[kind]} icon={ALERT_ICON[kind]} size={size}>
      {tr(budgetAlertLabels[kind])}
    </Badge>
  );
}

/** A quantity with its unit: the figure reads left to right, the unit in the interface language. */
export function Qty({ value, unit, className }: { value: number; unit?: Unit; className?: string }) {
  const { tr } = useI18n();
  return (
    <span className={cn('whitespace-nowrap', className)}>
      <span className="num">{formatQty(value)}</span>
      {/* A real space, so copied and read-aloud text says "50 bag", not "50bag". */}
      {unit ? <span className="text-ink-2">{` ${tr(unitLabels[unit])}`}</span> : null}
    </span>
  );
}

/** Days to (or past) the handover date; once the works are complete it shows the practical completion date. */
export function HandoverBadge({ project, daysToHandover, size }: { project: Project; daysToHandover: number; size?: 'sm' | 'md' }) {
  const { tr, date } = useI18n();
  const dayCount = useDayCount();
  if (project.status === 'completed' || project.status === 'closed') {
    return (
      <Badge tone="neutral" icon={Flag} size={size}>
        {tr(m.handedOver, { date: date(project.practicalCompletionDate ?? project.handoverDate, 'short') })}
      </Badge>
    );
  }
  if (daysToHandover < 0) {
    const late = Math.abs(daysToHandover);
    return (
      <Badge tone="bad" size={size}>
        {late === 1 ? tr(m.dayOverdue) : tr(m.daysOverdue, { n: late, days: dayCount(late) })}
      </Badge>
    );
  }
  if (daysToHandover === 0) {
    return (
      <Badge tone="warn" size={size}>
        {tr(m.handoverToday)}
      </Badge>
    );
  }
  const tone: Tone = daysToHandover <= 30 ? 'warn' : 'neutral';
  return (
    <Badge tone={tone} icon={tone === 'neutral' ? Clock : undefined} size={size}>
      {daysToHandover === 1 ? tr(m.dayRemaining) : tr(m.daysRemaining, { n: daysToHandover, days: dayCount(daysToHandover) })}
    </Badge>
  );
}

/**
 * Cost used % over progress %, as two bars on the same scale. The cost bar turns to the alert tone when the
 * data layer flags the item (over budget, or cost running more than the allowed points ahead of progress).
 */
export function CostProgressBars({
  usedPct,
  progressPct,
  alert,
  hasBudget = true,
  className,
}: {
  usedPct: number;
  progressPct: number;
  alert: BudgetAlertKind | null;
  hasBudget?: boolean;
  className?: string;
}) {
  const { tr } = useI18n();
  const costTone: Tone = alert === 'over_budget' ? 'bad' : alert === 'ahead_of_progress' ? 'warn' : 'neutral';
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)} role="group" aria-label={tr(m.usedVsProgressAria)}>
      <ProgressBar
        size="sm"
        value={usedPct}
        tone={costTone}
        label={hasBudget ? tr(m.costUsedOf, { pct: formatPct(usedPct) }) : tr(m.noBudgetYet)}
      />
      <ProgressBar size="sm" value={progressPct} tone="accent" label={tr(m.progressOf, { pct: formatPct(progressPct) })} />
    </div>
  );
}
