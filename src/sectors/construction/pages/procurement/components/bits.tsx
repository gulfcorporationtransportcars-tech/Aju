/** Small display pieces shared by the procurement screens: status badges, quantities, item cells, cost changes. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUp, Clock, Minus } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import type { Baisa } from '@/core/types';
import { Badge, Money, cn } from '@/core/ui';
import {
  purchaseOrderStatusLabels,
  settlementStatusLabels,
  unitLabels,
  type PurchaseOrder,
  type Supplier,
  type SupplierBill,
  type Unit,
} from '@/sectors/construction/data';
import { useDayCount } from '../hooks';
import { BILL_LOOK, PO_LOOK, billDisplayStatus, poDisplayStatus, qtyText } from '../lib';
import { m } from '../messages';

export function PoStatusBadge({ order, size }: { order: Pick<PurchaseOrder, 'status' | 'rejectedBy'>; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const status = poDisplayStatus(order);
  const look = PO_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(status === 'rejected' ? common.rejected : purchaseOrderStatusLabels[status])}
    </Badge>
  );
}

export function BillStatusBadge({ bill, size }: { bill: Pick<SupplierBill, 'status' | 'total' | 'paidAmount' | 'dueDate'>; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const status = billDisplayStatus(bill, todayISO());
  const look = BILL_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(status === 'overdue' ? common.overdue : settlementStatusLabels[status])}
    </Badge>
  );
}

/** "5 days late" on a delivery or a bill that is past its date. */
export function LateBadge({ days, size = 'sm' }: { days: number; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const dayCount = useDayCount();
  if (days <= 0) return null;
  return (
    <Badge tone="bad" icon={Clock} size={size}>
      {tr(m.late, { days: dayCount(days) })}
    </Badge>
  );
}

/** A quantity with its unit: the figure reads left to right, the unit in the interface language. */
export function Qty({ value, unit, className }: { value: number; unit?: Unit; className?: string }) {
  const { tr } = useI18n();
  return (
    <span className={cn('whitespace-nowrap', className)}>
      <span className="num">{qtyText(value)}</span>
      {/* A real space, not only a margin: copied text and screen readers get "1,200 عود", never "1,200عود". */}
      {unit ? <span className="text-ink-2">{` ${tr(unitLabels[unit])}`}</span> : null}
    </span>
  );
}

/** A SKU on a document line: its name in the interface language over the SKU code, linked to the SKU file. */
export function ItemCell({ line }: { line: { skuId: string; skuCode: string; name_ar: string; name_en: string } }) {
  const { L, tr } = useI18n();
  const { path } = useWorkspace();
  return (
    <div className="min-w-40">
      <p className="font-medium text-ink">{L(line)}</p>
      <Link to={path(`catalog/${line.skuId}`)} className="num text-[13px] text-accent-ink hover:underline" title={tr(m.openSku)}>
        {line.skuCode}
      </Link>
    </div>
  );
}

/** A supplier's name linked to its file (plain text for a role that cannot open the supplier register). */
export function SupplierName({ supplier, link, className }: { supplier: Supplier | undefined; link: boolean; className?: string }) {
  const { L, tr } = useI18n();
  const { path } = useWorkspace();
  if (!supplier) return <span className={cn('text-ink-2', className)}>{tr(m.unknownSupplier)}</span>;
  if (!link) return <span className={className}>{L(supplier)}</span>;
  return (
    <Link to={path(`suppliers?supplier=${supplier.id}`)} className={cn('text-accent-ink hover:underline', className)} title={tr(m.openSupplier)}>
      {L(supplier)}
    </Link>
  );
}

/** "before → after" for a quantity or a cost; the arrow mirrors with the reading direction. */
export function Change({ before, after }: { before: ReactNode; after: ReactNode }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 whitespace-nowrap">
      <span className="text-ink-2">{before}</span>
      <ArrowRight className="rtl-flip size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      <span className="font-medium text-ink">{after}</span>
    </span>
  );
}

/** Old → new moving-average cost with the direction of the change spelled out (never colour alone). */
export function CostChange({ before, after, labels }: { before: Baisa; after: Baisa; labels: { up: string; down: string; same: string } }) {
  const direction = after > before ? 'up' : after < before ? 'down' : 'same';
  const Icon = direction === 'up' ? ArrowUp : direction === 'down' ? ArrowDown : Minus;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <Change before={<Money value={before} plain />} after={<Money value={after} plain />} />
      <span
        className={cn(
          'inline-flex items-center gap-0.5 text-xs font-medium',
          direction === 'up' ? 'text-warn' : direction === 'down' ? 'text-good' : 'text-ink-3',
        )}
      >
        <Icon className="size-3 shrink-0" aria-hidden="true" />
        {labels[direction]}
      </span>
    </span>
  );
}
