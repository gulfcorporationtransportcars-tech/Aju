/** Small display pieces shared by the site screens: status badges, project links and the project filter. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, Select, cn } from '@/core/ui';
import {
  allocationStatusLabels,
  equipmentStatusLabels,
  settlementStatusLabels,
  subcontractStatusLabels,
  weatherLabels,
  type AllocationStatus,
  type BoqItem,
  type Equipment,
  type Project,
  type SettlementStatus,
  type SubcontractStatus,
  type Weather,
} from '@/sectors/construction/data';
import {
  ALLOCATION_STATUS_ICON,
  ALLOCATION_STATUS_TONE,
  EQUIPMENT_STATUS_ICON,
  EQUIPMENT_STATUS_TONE,
  INACTIVE_ICON,
  SETTLEMENT_ICON,
  SETTLEMENT_TONE,
  SUBCONTRACT_STATUS_ICON,
  SUBCONTRACT_STATUS_TONE,
  WEATHER_ICON,
} from '../lib';
import { m } from '../messages';

type BadgeSize = 'sm' | 'md';

/** Status of a machine; a machine taken out of the register reads "Inactive" whatever its last status. */
export function EquipmentStatusBadge({ equipment, size }: { equipment: Pick<Equipment, 'status' | 'active'>; size?: BadgeSize }) {
  const { tr } = useI18n();
  if (!equipment.active) {
    return (
      <Badge tone="neutral" icon={INACTIVE_ICON} size={size}>
        {tr(m.inactive)}
      </Badge>
    );
  }
  return (
    <Badge tone={EQUIPMENT_STATUS_TONE[equipment.status]} icon={EQUIPMENT_STATUS_ICON[equipment.status]} size={size}>
      {tr(equipmentStatusLabels[equipment.status])}
    </Badge>
  );
}

export function AllocationStatusBadge({ status, size }: { status: AllocationStatus; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone={ALLOCATION_STATUS_TONE[status]} icon={ALLOCATION_STATUS_ICON[status]} size={size}>
      {tr(allocationStatusLabels[status])}
    </Badge>
  );
}

export function SubcontractStatusBadge({ status, size }: { status: SubcontractStatus; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone={SUBCONTRACT_STATUS_TONE[status]} icon={SUBCONTRACT_STATUS_ICON[status]} size={size}>
      {tr(subcontractStatusLabels[status])}
    </Badge>
  );
}

export function SettlementBadge({ status, size }: { status: SettlementStatus; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone={SETTLEMENT_TONE[status]} icon={SETTLEMENT_ICON[status]} size={size}>
      {tr(settlementStatusLabels[status])}
    </Badge>
  );
}

export function WeatherBadge({ weather, size }: { weather: Weather; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone="neutral" icon={WEATHER_ICON[weather]} size={size}>
      {tr(weatherLabels[weather])}
    </Badge>
  );
}

/** A project as two lines: its name (a link to the project file) over its code. */
export function ProjectCell({ project, className }: { project: Project | undefined; className?: string }) {
  const { L } = useI18n();
  const { path } = useWorkspace();
  if (!project) return <span className="text-ink-3">—</span>;
  return (
    <span className={cn('flex max-w-48 min-w-32 flex-col', className)}>
      <Link to={path(`projects/${project.id}`)} className="w-fit hover:text-accent-ink hover:underline">
        {L(project)}
      </Link>
      <span className="num self-start text-xs text-ink-2">{project.code}</span>
    </span>
  );
}

/** A BOQ item as two lines: its code over its description; "General" when the document names no item. */
export function BoqItemCell({ item, className }: { item: BoqItem | undefined; className?: string }) {
  const { tr, L } = useI18n();
  if (!item) return <span className="text-ink-2">{tr(m.generalSite)}</span>;
  return (
    <span className={cn('flex max-w-44 min-w-24 flex-col', className)}>
      <span className="num self-start font-medium">{item.code}</span>
      <span className="truncate text-xs text-ink-2" title={L(item, 'description')}>
        {L(item, 'description')}
      </span>
    </span>
  );
}

/** "All projects" + the projects a list can be narrowed to. */
export function ProjectFilter({
  projects,
  value,
  onChange,
  className,
}: {
  projects: readonly Project[];
  value: string;
  onChange: (projectId: string) => void;
  className?: string;
}) {
  const { tr, L } = useI18n();
  return (
    <Select
      className={cn('w-full sm:w-72', className)}
      aria-label={tr(m.filterProject)}
      value={value}
      onChange={onChange}
      options={[{ value: '', label: tr(m.allProjects) }, ...projects.map((project) => ({ value: project.id, label: `${project.code} ${L(project)}` }))]}
    />
  );
}

/** A labelled figure for chart footers and summary strips: small label over the value. */
export function Figure({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-[13px] text-ink-2">{label}</p>
      <p className="text-sm font-semibold text-ink">{children}</p>
    </div>
  );
}
