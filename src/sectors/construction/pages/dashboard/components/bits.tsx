/** Small display pieces shared by the dashboard, the catalog and the SKU file. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { hasRole, useCurrentUser, type Role } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, cn } from '@/core/ui';
import {
  movementTypeLabels,
  stockStatus,
  stockStatusLabels,
  unitLabels,
  type Sku,
  type StockMovementType,
  type StockStatus,
  type Unit,
} from '@/sectors/construction/data';
import { MOVEMENT_LOOK, STOCK_LOOK, qtyText } from '../lib';

/** Text link in the accent ink, used for document numbers and names that open another screen. */
export const TEXT_LINK = 'rounded-sm font-medium text-accent-ink underline-offset-2 hover:underline';

export function StockStatusBadge({ status, size }: { status: StockStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const look = STOCK_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(stockStatusLabels[status])}
    </Badge>
  );
}

/** Stock status of a SKU — an inactive SKU says so instead. */
export function SkuStatusBadge({ sku, size }: { sku: Pick<Sku, 'stockQty' | 'minStock'>; size?: 'sm' | 'md' }) {
  return <StockStatusBadge status={stockStatus(sku)} size={size} />;
}

export function MovementTypeBadge({ type, size }: { type: StockMovementType; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const look = MOVEMENT_LOOK[type];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(movementTypeLabels[type])}
    </Badge>
  );
}

/** A quantity with its unit: the figure reads left to right, the unit follows in the interface language. */
export function Qty({ value, unit, strong = false, className }: { value: number; unit?: Unit; strong?: boolean; className?: string }) {
  const { tr } = useI18n();
  return (
    <span className={cn('whitespace-nowrap', className)}>
      <span className={cn('num', strong && 'font-semibold text-ink')}>{qtyText(value)}</span>
      {unit ? <span className="ms-1 text-ink-2">{tr(unitLabels[unit])}</span> : null}
    </span>
  );
}

/**
 * A document number or a name that opens another screen of the department — as a link for a role that screen
 * lets in, as plain text for everyone else (so nobody is sent to "access denied").
 */
export function ScreenLink({
  to,
  roles,
  children,
  className,
  numeric = false,
  label,
}: {
  /** Workspace-relative address. */
  to: string;
  roles: readonly Role[] | undefined;
  children: ReactNode;
  className?: string;
  /** Document numbers and codes: left to right with tabular figures. */
  numeric?: boolean;
  /** Accessible name when the visible text is not enough. */
  label?: string;
}) {
  const { path } = useWorkspace();
  const user = useCurrentUser();
  if (!hasRole(user, roles)) return <span className={cn(numeric && 'num', className)}>{children}</span>;
  return (
    <Link to={path(to)} aria-label={label} className={cn(TEXT_LINK, numeric && 'num', className)}>
      {children}
    </Link>
  );
}
