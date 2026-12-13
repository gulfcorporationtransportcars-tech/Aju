/** One open order as a tappable card — used by the takeaway / drive-up / delivery queues and the open-orders drawer. */
import { useMemo } from 'react';
import { BellRing, PencilLine } from 'lucide-react';
import { useI18n, type I18n } from '@/core/i18n';
import { useVat } from '@/core/settings';
import { cn, Money } from '@/core/ui';
import { DELIVERY_CHANNEL_LABELS, orderTotals, type Order } from '@/sectors/restaurant/data';
import { countLabel, GUEST_FORMS, ITEM_FORMS, lineCounts } from '../lib';
import { m } from '../messages';
import { CountPill, Elapsed, MODE_ICON } from './bits';

export interface OrderIdentity {
  /** Who or where the order is for: the table, the customer, the car, the delivery channel. */
  primary: string;
  /** The primary text is a plate or a number: keep it left-to-right. */
  primaryLtr: boolean;
  secondary?: string;
  secondaryLtr?: boolean;
}

/** What identifies an order to the staff, by order type. */
export function orderIdentity(order: Order, tableLabel: string | undefined, i18n: Pick<I18n, 'tr' | 'lang'>): OrderIdentity {
  const { tr, lang } = i18n;
  switch (order.mode) {
    case 'dine_in':
      return {
        primary: tr(m.tableLabel, { label: tableLabel ?? '—' }),
        primaryLtr: false,
        ...(order.guests ? { secondary: countLabel(order.guests, GUEST_FORMS, lang) } : {}),
      };
    case 'takeaway':
      return {
        primary: order.customerName ?? tr(m.walkIn),
        primaryLtr: false,
        ...(order.customerPhone ? { secondary: order.customerPhone, secondaryLtr: true } : {}),
      };
    case 'drive_up':
      if (order.carPlate) {
        const secondary = order.carDescription ?? order.customerName;
        return { primary: order.carPlate, primaryLtr: true, ...(secondary ? { secondary } : {}) };
      }
      return {
        primary: order.carDescription ?? tr(m.carUnknown),
        primaryLtr: false,
        ...(order.customerName ? { secondary: order.customerName } : {}),
      };
    case 'delivery': {
      const channel = order.channel ? tr(DELIVERY_CHANNEL_LABELS[order.channel]) : tr(m.deliveryQueue);
      if (order.externalRef) return { primary: channel, primaryLtr: false, secondary: order.externalRef, secondaryLtr: true };
      const who = order.customerName ?? order.customerPhone;
      return { primary: channel, primaryLtr: false, ...(who ? { secondary: who, secondaryLtr: !order.customerName } : {}) };
    }
  }
}

export interface OrderCardProps {
  order: Order;
  /** Label of the order's table (dine-in). */
  tableLabel?: string;
  now: number;
  /** This order is the one in the cart. */
  active: boolean;
  /** Show the order type icon (lists that mix order types). */
  showMode?: boolean;
  onSelect: () => void;
}

export function OrderCard({ order, tableLabel, now, active, showMode = false, onSelect }: OrderCardProps) {
  const i18n = useI18n();
  const { tr, lang } = i18n;
  const vat = useVat();
  const totals = useMemo(() => orderTotals(order, vat), [order, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);
  const counts = useMemo(() => lineCounts(order), [order]);
  const identity = orderIdentity(order, tableLabel, i18n);
  const ModeIcon = MODE_ICON[order.mode];
  const progress =
    counts.units === 0
      ? tr(m.nothingYet)
      : counts.cooking > 0
        ? tr(m.inKitchen, { n: counts.cooking })
        : counts.draft === 0 && counts.ready === 0
          ? tr(m.allServed)
          : countLabel(counts.units, ITEM_FORMS, lang);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      data-testid={`pos-order-${order.number}`}
      className={cn(
        'flex w-full min-w-0 flex-col gap-1 rounded-xl border-2 bg-surface px-3 py-2.5 text-start transition-colors',
        active ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong active:bg-sunken',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-base font-bold text-ink">
          {showMode ? <ModeIcon className="size-[18px] shrink-0 text-ink-2" aria-hidden="true" /> : null}
          <span className="sr-only">{tr(m.ticketShort)}</span>
          <span className="num">#{order.ticketNo}</span>
          {active ? <span className="truncate text-[15px] font-medium text-accent-ink">{tr(m.onScreen)}</span> : null}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="sr-only">{tr(m.waitingFor)}</span>
          <Elapsed since={order.openedAt} now={now} className="text-[15px] font-semibold text-ink" />
        </span>
      </span>
      <span className="flex min-w-0 items-baseline gap-2 text-[15px]">
        <span className={cn('min-w-0 truncate font-medium text-ink', identity.primaryLtr && 'num')}>{identity.primary}</span>
        {identity.secondary ? <span className={cn('min-w-0 shrink truncate text-ink-2', identity.secondaryLtr && 'num')}>{identity.secondary}</span> : null}
      </span>
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[15px] text-ink-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{progress}</span>
          {counts.draft > 0 ? <CountPill icon={PencilLine} count={counts.draft} tone="accent" label={tr(m.unsentCount, { n: counts.draft })} /> : null}
          {counts.ready > 0 ? <CountPill icon={BellRing} count={counts.ready} tone="good" label={tr(m.readyCount, { n: counts.ready })} /> : null}
        </span>
        <Money value={totals.total} plain className="font-semibold text-ink" />
      </span>
    </button>
  );
}
