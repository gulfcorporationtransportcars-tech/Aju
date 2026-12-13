/** Top controls of the point of sale: order-type switch, shift status chip and the open-orders button. */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, ClipboardList, Vault } from 'lucide-react';
import { findUser, useHasRole } from '@/core/auth';
import { todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Button, cn, SegmentedControl } from '@/core/ui';
import { currentShift, ORDER_MODE_LABELS, ORDER_MODES, RESTAURANT_ROLES, useRestaurantQuery, type OrderMode } from '@/sectors/restaurant/data';
import { m } from '../messages';
import { MODE_ICON } from './bits';

/* ------------------------------- order type ------------------------------- */

export function ModeSwitch({ mode, onChange, icons = true, className }: { mode: OrderMode; onChange: (mode: OrderMode) => void; icons?: boolean; className?: string }) {
  const { tr } = useI18n();
  const options = useMemo(
    () => ORDER_MODES.map((value) => ({ value, label: tr(ORDER_MODE_LABELS[value]), testId: `pos-mode-${value}`, ...(icons ? { icon: MODE_ICON[value] } : {}) })),
    [tr, icons],
  );
  return <SegmentedControl size="touch" label={tr(m.orderModes)} value={mode} onChange={onChange} options={options} className={className} />;
}

/* ------------------------------- shift chip ------------------------------- */

/**
 * The open shift (cashier, since when) or "No open shift". Ordering and sending work without a shift; payment
 * needs one. Cashiers and managers get a link to the shift screen.
 */
export function ShiftChip({ className }: { className?: string }) {
  const { tr, L, time, dateTime } = useI18n();
  const { path } = useWorkspace();
  const shift = useRestaurantQuery((data) => currentShift(data));
  const mayOpenShift = useHasRole(RESTAURANT_ROLES.shift);

  const cashier = shift ? findUser(shift.cashierId) : undefined;
  const since = shift ? (toOmanDate(shift.openedAt) === todayISO() ? time(shift.openedAt) : dateTime(shift.openedAt)) : '';
  const body = (
    <>
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', shift ? 'bg-good-soft text-good' : 'bg-warn-soft text-warn')}>
        <Vault className="size-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[15px] font-semibold text-ink">{shift ? tr(m.shiftOpenSince, { time: since }) : tr(m.noOpenShift)}</span>
        <span className="block truncate text-[15px] text-ink-2">
          {shift ? (cashier ? L(cashier) : <span className="num">{shift.cashierId}</span>) : tr(mayOpenShift ? m.noShiftHint : m.noShiftAskCashier)}
        </span>
      </span>
    </>
  );
  const box = cn('flex h-14 min-w-0 items-center gap-2.5 rounded-md border px-2.5 text-start', shift ? 'border-line bg-surface' : 'border-warn/40 bg-warn-soft/50', className);

  if (!mayOpenShift) {
    return (
      <div data-testid="pos-shift-chip" data-shift={shift ? 'open' : 'none'} className={box}>
        {body}
      </div>
    );
  }
  return (
    <Link
      to={path('shift')}
      title={tr(m.goToShift)}
      data-testid="pos-shift-chip"
      data-shift={shift ? 'open' : 'none'}
      className={cn(box, 'transition-colors hover:border-line-strong active:bg-sunken')}
    >
      {body}
      <ChevronRight className="rtl-flip size-5 shrink-0 text-ink-3" aria-hidden="true" />
    </Link>
  );
}

/* ------------------------------- open orders ------------------------------ */

export function OpenOrdersButton({ count, onClick, compact = false, className }: { count: number; onClick: () => void; compact?: boolean; className?: string }) {
  const { tr } = useI18n();
  return (
    <Button size="touch" icon={ClipboardList} onClick={onClick} className={cn('shrink-0 px-4', className)} data-testid="pos-open-orders" aria-haspopup="dialog">
      <span className="flex items-center gap-2">
        <span className={cn(compact && 'sr-only')}>{tr(m.openOrders)}</span>
        <span className={cn('num min-w-7 rounded-full px-2 py-0.5 text-center text-[15px] font-semibold', count > 0 ? 'bg-accent-soft text-accent-ink' : 'bg-sunken text-ink-2')}>{count}</span>
      </span>
    </Button>
  );
}
