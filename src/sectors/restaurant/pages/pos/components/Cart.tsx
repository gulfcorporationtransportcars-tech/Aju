/**
 * The cart region: the order on screen. Header (order type, table / customer / car / channel, ticket, opened time
 * and running timer), the lines — unsent ones apart from those already at the kitchen, with their kitchen status —
 * the totals, and the actions: Send to kitchen, Hold, Pay and the bill tools.
 */
import { useEffect, useMemo, useRef } from 'react';
import {
  BadgePercent,
  Ban,
  ChevronDown,
  Clock3,
  CreditCard,
  MessageSquareText,
  PauseCircle,
  PencilLine,
  Percent,
  Plus,
  Printer,
  ReceiptText,
  Replace,
  Send,
  SlidersHorizontal,
  Split,
  Trash2,
  UserRoundPen,
  type LucideIcon,
} from 'lucide-react';
import { findUser, useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useNow } from '@/core/lib/hooks';
import { useVat } from '@/core/settings';
import type { Msg } from '@/core/types';
import { Badge, Button, cn, EmptyState, IconButton, Money, QtyStepper, useToast } from '@/core/ui';
import {
  errorMessage,
  lineAmount,
  LINE_STATUS_LABELS,
  MAX_LINE_QTY,
  ORDER_MODE_LABELS,
  orderTotals,
  RESTAURANT_ROLES,
  rc,
  removeLine,
  updateLine,
  type Order,
  type OrderLine,
  type OrderMode,
  type OrderTotals,
  type TableState,
} from '@/sectors/restaurant/data';
import { countLabel, ITEM_FORMS, modifierSummary } from '../lib';
import { m } from '../messages';
import { Elapsed, LINE_LOOK, MODE_ICON } from './bits';
import { newOrderLabel } from './OrderContext';
import { orderIdentity } from './OrderCard';
import type { CheckoutKind } from './PosDialogs';

const EMPTY_TEXT: Record<OrderMode, Msg> = {
  dine_in: m.noOrderDineIn,
  takeaway: m.noOrderTakeaway,
  drive_up: m.noOrderDriveUp,
  delivery: m.noOrderDelivery,
};

export interface CartProps {
  /** The order on screen. */
  order: Order | null;
  /** Current order type — decides what the empty cart invites the user to do. */
  mode: OrderMode;
  /** State of the order's table (dine-in): its label and every open bill seated there. */
  table: TableState | undefined;
  /** The draft line whose controls are shown. */
  selectedLineId: string | null;
  onSelectLine: (lineId: string | null) => void;
  /** Re-open the item sheet for a draft line. */
  onEditLine: (line: OrderLine) => void;
  onEditDetails: () => void;
  onCancelOrder: () => void;
  onHold: () => void;
  onSend: () => void;
  /** Open a checkout dialog for this order (`lineId` for the Void button of a sent line). */
  onDialog: (kind: CheckoutKind, lineId?: string) => void;
  /** Another bill of the same table was tapped. */
  onSwitchBill: (orderId: string) => void;
  /** Empty cart: start an order (or, for dine-in on a phone, go and choose a table). */
  onStart?: () => void;
  className?: string;
}

export function Cart({ order, mode, className, ...rest }: CartProps) {
  const { tr } = useI18n();
  return (
    // On a short screen the lines keep a usable height and the whole cart scrolls instead.
    <section aria-label={tr(m.cartRegion)} data-testid="pos-cart" className={cn('scrollbar-thin flex min-h-0 min-w-0 flex-col overflow-y-auto overscroll-contain bg-surface', className)}>
      {order ? <CartOrder order={order} {...rest} /> : <CartEmpty mode={mode} onStart={rest.onStart} />}
    </section>
  );
}

/* ---------------------------------- empty --------------------------------- */

function CartEmpty({ mode, onStart }: { mode: OrderMode; onStart?: () => void }) {
  const { tr } = useI18n();
  return (
    <EmptyState
      icon={ReceiptText}
      title={tr(m.noOrder)}
      description={tr(EMPTY_TEXT[mode])}
      className="my-auto"
      action={
        onStart ? (
          <Button size="touch" variant="primary" icon={Plus} onClick={onStart} data-testid="pos-cart-start">
            {mode === 'dine_in' ? tr(m.chooseTable) : tr(newOrderLabel(mode))}
          </Button>
        ) : undefined
      }
    />
  );
}

/* ---------------------------------- order --------------------------------- */

function CartOrder({
  order,
  table,
  selectedLineId,
  onSelectLine,
  onEditLine,
  onEditDetails,
  onCancelOrder,
  onHold,
  onSend,
  onDialog,
  onSwitchBill,
}: Omit<CartProps, 'mode' | 'className' | 'onStart' | 'order'> & { order: Order }) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const mayPay = useHasRole(RESTAURANT_ROLES.payments);
  const totals = useMemo(() => orderTotals(order, vat), [order, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);

  const drafts = order.lines.filter((line) => line.status === 'draft');
  const fired = order.lines.filter((line) => line.status !== 'draft' && line.status !== 'void');
  const voided = order.lines.filter((line) => line.status === 'void');
  const draftUnits = drafts.reduce((sum, line) => sum + line.qty, 0);
  const hasItems = totals.itemCount > 0;
  const bills = table?.orders ?? [];

  const changeQty = (line: OrderLine, qty: number) => {
    const result = updateLine(order.id, line.id, { qty });
    if (!result.ok) toast.error(tr(errorMessage(result.error)));
  };
  const remove = (line: OrderLine) => {
    const result = removeLine(order.id, line.id);
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    if (selectedLineId === line.id) onSelectLine(null);
  };

  return (
    <>
      <CartHeader order={order} tableLabel={table?.table.label} onEditDetails={onEditDetails} onCancelOrder={onCancelOrder} />

      {bills.length > 1 ? (
        <div role="group" aria-label={tr(m.billsOnTable)} className="flex gap-1.5 overflow-x-auto border-b border-line px-3 py-1.5">
          {bills.map((bill, index) => (
            <button
              key={bill.id}
              type="button"
              aria-current={bill.id === order.id ? 'true' : undefined}
              onClick={() => onSwitchBill(bill.id)}
              className={cn(
                'h-12 shrink-0 rounded-md border-2 px-4 text-[15px] font-semibold transition-colors',
                bill.id === order.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-2 hover:border-line-strong active:bg-sunken',
              )}
            >
              {tr(m.billOf, { n: index + 1 })}
            </button>
          ))}
        </div>
      ) : null}

      <div className="scrollbar-thin min-h-40 flex-1 overflow-y-auto overscroll-contain" data-testid="pos-cart-lines">
        {order.lines.length === 0 ? <EmptyState icon={ReceiptText} title={tr(m.emptyOrder)} description={tr(m.emptyOrderHint)} className="py-8" /> : null}

        {drafts.length > 0 ? (
          <section aria-label={tr(m.notSentSection)}>
            <SectionHeading icon={PencilLine} tone="accent" label={tr(m.notSentSection)} count={countLabel(draftUnits, ITEM_FORMS, lang)} />
            <ul>
              {drafts.map((line) => (
                <DraftLine
                  key={line.id}
                  line={line}
                  selected={line.id === selectedLineId}
                  onSelect={() => onSelectLine(line.id === selectedLineId ? null : line.id)}
                  onQty={(qty) => changeQty(line, qty)}
                  onEdit={() => onEditLine(line)}
                  onRemove={() => remove(line)}
                />
              ))}
            </ul>
          </section>
        ) : null}

        {fired.length > 0 ? (
          <section aria-label={tr(m.sentSection)}>
            <SectionHeading icon={Send} tone="neutral" label={tr(m.sentSection)} />
            <ul className="divide-y divide-line">
              {fired.map((line) => (
                <FiredLine key={line.id} line={line} onVoid={() => onDialog('voidLine', line.id)} />
              ))}
            </ul>
          </section>
        ) : null}

        {voided.length > 0 ? (
          <ul className="divide-y divide-line border-t border-line">
            {voided.map((line) => (
              <VoidedLine key={line.id} line={line} />
            ))}
          </ul>
        ) : null}
      </div>

      <CartTotals order={order} totals={totals} />

      <div className="flex flex-col gap-1.5 px-3 pt-2 pb-3">
        <div className="flex gap-1.5">
          <Button size="touch" icon={PauseCircle} onClick={onHold} className="shrink-0 px-4" data-testid="pos-hold">
            {tr(m.hold)}
          </Button>
          <Button
            size="touch"
            variant={drafts.length > 0 ? 'primary' : 'secondary'}
            icon={Send}
            flipIcon
            disabled={drafts.length === 0}
            onClick={onSend}
            className="min-w-0 flex-1 px-3"
            data-testid="pos-send"
          >
            {drafts.length > 0 ? tr(m.sendCount, { n: draftUnits }) : tr(m.sendToKitchen)}
          </Button>
        </div>
        <Button
          size="touch"
          variant={drafts.length > 0 || !mayPay ? 'outline' : 'primary'}
          icon={CreditCard}
          block
          disabled={!mayPay || !hasItems}
          onClick={() => onDialog('pay')}
          className="px-3"
          data-testid="pos-pay"
        >
          <span className="flex items-baseline justify-center gap-2.5">
            <span>{tr(m.pay)}</span>
            <Money value={totals.total} tone="none" className="font-semibold" />
          </span>
        </Button>
        {!mayPay ? (
          <p className="text-[15px] leading-snug text-ink-2" data-testid="pos-pay-hint">
            {tr(m.payCashierOnly)}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-1.5">
          <ToolButton icon={Percent} label={tr(m.discount)} disabled={!hasItems} onClick={() => onDialog('discount')} testId="pos-discount" />
          <ToolButton icon={Split} label={tr(m.splitBill)} disabled={!hasItems} onClick={() => onDialog('split')} testId="pos-split" />
          <ToolButton
            icon={Replace}
            label={tr(m.mergeMove)}
            title={order.mode === 'dine_in' ? tr(m.mergeMoveTable) : tr(m.dineInOnly)}
            ariaLabel={tr(m.mergeMoveTable)}
            disabled={order.mode !== 'dine_in'}
            onClick={() => onDialog('merge')}
            testId="pos-merge"
          />
          <ToolButton icon={Printer} label={tr(m.printBill)} disabled={!hasItems} onClick={() => onDialog('bill')} testId="pos-print-bill" />
        </div>
      </div>
    </>
  );
}

function ToolButton({ icon, label, title, ariaLabel, disabled, onClick, testId }: { icon: LucideIcon; label: string; title?: string; ariaLabel?: string; disabled?: boolean; onClick: () => void; testId: string }) {
  return (
    <Button size="lg" icon={icon} disabled={disabled} onClick={onClick} title={title} aria-label={ariaLabel} className="h-12 min-w-0 px-2.5" data-testid={testId}>
      <span className="block truncate">{label}</span>
    </Button>
  );
}

/* --------------------------------- header --------------------------------- */

function CartHeader({ order, tableLabel, onEditDetails, onCancelOrder }: { order: Order; tableLabel: string | undefined; onEditDetails: () => void; onCancelOrder: () => void }) {
  const i18n = useI18n();
  const { tr, L, time } = i18n;
  const now = useNow(1000);
  const identity = orderIdentity(order, tableLabel, i18n);
  const ModeIcon = MODE_ICON[order.mode];
  const waiter = findUser(order.waiterId);
  return (
    <header className="flex items-start gap-1.5 border-b border-line py-2 ps-3 pe-1.5" data-testid="pos-cart-header">
      <div className="min-w-0 flex-1 leading-snug">
        <p className="flex items-baseline gap-2">
          <span className={cn('min-w-0 truncate text-lg font-semibold text-ink', identity.primaryLtr && 'num')}>{identity.primary}</span>
          <span className="shrink-0 text-[15px] font-semibold text-ink-2">
            <span className="sr-only">{tr(m.ticketShort)}</span>
            <span className="num">#{order.ticketNo}</span>
          </span>
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-[15px] text-ink-2">
          <ModeIcon className="size-4 shrink-0 text-accent-ink" aria-hidden="true" />
          <span className="shrink-0">{tr(ORDER_MODE_LABELS[order.mode])}</span>
          {identity.secondary ? <span className={cn('min-w-0 truncate text-ink', identity.secondaryLtr && 'num')}>{identity.secondary}</span> : null}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-[15px] text-ink-2">
          <Clock3 className="size-4 shrink-0" aria-hidden="true" />
          <span className="num shrink-0">{time(order.openedAt)}</span>
          <span className="sr-only">{tr(m.openedTimer)}</span>
          <Elapsed since={order.openedAt} now={now} className="shrink-0 rounded-md bg-sunken px-1.5 font-semibold text-ink" />
          {waiter ? <span className="min-w-0 truncate">{L(waiter)}</span> : null}
        </p>
        {order.note ? (
          <p className="mt-0.5 flex items-start gap-1 text-[15px] font-medium text-warn" data-testid="pos-order-note">
            <MessageSquareText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="line-clamp-2 min-w-0 break-words">{order.note}</span>
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0">
        <IconButton icon={UserRoundPen} label={tr(m.editDetails)} size="lg" onClick={onEditDetails} className="size-12" data-testid="pos-edit-details" />
        <IconButton icon={Trash2} label={tr(m.cancelOrder)} size="lg" onClick={onCancelOrder} className="size-12 text-bad not-disabled:hover:text-bad" data-testid="pos-cancel-order" />
      </div>
    </header>
  );
}

/* ---------------------------------- lines --------------------------------- */

function SectionHeading({ icon: Icon, tone, label, count }: { icon: LucideIcon; tone: 'accent' | 'neutral'; label: string; count?: string }) {
  return (
    <h3 className={cn('sticky top-0 z-10 flex items-center gap-1.5 px-3 py-1.5 text-[15px] font-semibold', tone === 'accent' ? 'bg-accent-soft text-accent-ink' : 'bg-sunken text-ink-2')}>
      <Icon className={cn('size-4 shrink-0', tone === 'neutral' && 'rtl-flip')} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count ? <span className="shrink-0 font-medium">{count}</span> : null}
    </h3>
  );
}

/** Name with size, modifiers and kitchen note of a line. */
function LineText({ line, muted = false }: { line: OrderLine; muted?: boolean }) {
  const { L, lang, amount } = useI18n();
  const modifiers = modifierSummary(line, lang, amount);
  return (
    <>
      <span className={cn('block text-base leading-snug font-semibold', muted ? 'text-ink-2 line-through' : 'text-ink')}>
        {L(line)}
        {line.size ? <span className="font-normal text-ink-2"> ({L(line.size)})</span> : null}
      </span>
      {modifiers ? <span className={cn('block text-[15px] leading-snug text-ink-2', muted && 'line-through')}>{modifiers}</span> : null}
      {line.note ? (
        <span className="mt-0.5 flex items-start gap-1 text-[15px] leading-snug font-medium text-warn">
          <MessageSquareText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{line.note}</span>
        </span>
      ) : null}
    </>
  );
}

function QtyMark({ qty, tone }: { qty: number; tone: 'accent' | 'neutral' | 'muted' }) {
  return (
    <span
      className={cn(
        'num mt-px grid h-7 min-w-9 shrink-0 place-items-center rounded-md border px-1 text-base leading-none font-bold',
        tone === 'accent' ? 'border-accent/40 bg-surface text-accent-ink' : tone === 'neutral' ? 'border-line bg-surface text-ink' : 'border-line bg-sunken text-ink-3 line-through',
      )}
    >
      {qty}×
    </span>
  );
}

interface DraftLineProps {
  line: OrderLine;
  selected: boolean;
  onSelect: () => void;
  onQty: (qty: number) => void;
  onEdit: () => void;
  onRemove: () => void;
}

/** A line not sent yet: tap it to show its quantity stepper, edit and remove. */
function DraftLine({ line, selected, onSelect, onQty, onEdit, onRemove }: DraftLineProps) {
  const { tr, L, lang, money } = useI18n();
  const amount = lineAmount(line);
  const row = useRef<HTMLLIElement>(null);
  // The line just added or tapped brings its controls into view.
  useEffect(() => {
    if (selected && row.current) revealInList(row.current);
  }, [selected]);
  return (
    <li ref={row} data-testid="pos-line-draft" data-line-id={line.id} className={cn('scroll-mt-9 border-s-4 border-b border-b-line border-s-accent', selected && 'bg-accent-soft/40')}>
      <button
        type="button"
        aria-expanded={selected}
        aria-label={tr(m.showControls, { name: L(line), qty: countLabel(line.qty, ITEM_FORMS, lang), amount: money(amount) })}
        onClick={onSelect}
        className="flex min-h-14 w-full items-start gap-2 px-2.5 py-2 text-start active:bg-accent-soft/60"
      >
        <QtyMark qty={line.qty} tone="accent" />
        <span className="min-w-0 flex-1">
          <LineText line={line} />
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <Money value={amount} plain className="text-base font-semibold text-ink" />
          <ChevronDown className={cn('size-4 text-ink-3 transition-transform', selected && 'rotate-180')} aria-hidden="true" />
        </span>
      </button>
      {selected ? (
        <div className="flex items-center gap-2 px-2.5 pb-2.5">
          <QtyStepper size="touch" label={tr(m.lineQty, { name: L(line) })} value={line.qty} onChange={onQty} min={1} max={MAX_LINE_QTY} className="h-[3.125rem]" />
          <span className="flex-1" />
          <IconButton icon={SlidersHorizontal} variant="secondary" size="lg" label={tr(m.editLineOf, { name: L(line) })} onClick={onEdit} className="size-12" data-testid="pos-line-edit" />
          <IconButton icon={Trash2} variant="danger" size="lg" label={tr(m.removeLineOf, { name: L(line) })} onClick={onRemove} className="size-12" data-testid="pos-line-remove" />
        </div>
      ) : null}
    </li>
  );
}

/**
 * Scroll the nearest scrolling box just enough to show the whole row, below the sticky section heading. Only that
 * box moves — never the page (`scrollIntoView` would also push the top bar away).
 */
function revealInList(row: HTMLElement, headingGap = 36): void {
  for (let box = row.parentElement; box; box = box.parentElement) {
    const { overflowY } = window.getComputedStyle(box);
    if ((overflowY !== 'auto' && overflowY !== 'scroll') || box.scrollHeight <= box.clientHeight) continue;
    const area = box.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top < area.top + headingGap) box.scrollTop -= area.top + headingGap - rect.top;
    else if (rect.bottom > area.bottom) box.scrollTop += Math.min(rect.bottom - area.bottom, rect.top - area.top - headingGap);
    return;
  }
}

/** A line at the kitchen or beyond: its kitchen status, and Void (needs a manager). */
function FiredLine({ line, onVoid }: { line: OrderLine; onVoid: () => void }) {
  const { tr, L } = useI18n();
  const look = LINE_LOOK[line.status];
  return (
    <li data-testid="pos-line-sent" data-line-id={line.id} data-status={line.status} className="flex items-start gap-2 border-s-4 border-s-transparent px-2.5 py-2">
      <QtyMark qty={line.qty} tone="neutral" />
      <span className="min-w-0 flex-1">
        <LineText line={line} />
        <span className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <Badge tone={look.tone} icon={look.icon}>
            {tr(LINE_STATUS_LABELS[line.status])}
          </Badge>
          <Money value={lineAmount(line)} plain className="text-base font-semibold text-ink" />
        </span>
      </span>
      <Button size="lg" variant="ghost" onClick={onVoid} aria-label={tr(m.voidLineOf, { name: L(line) })} className="h-12 shrink-0 px-2.5 text-[15px] text-bad not-disabled:hover:text-bad" data-testid="pos-line-void">
        {tr(m.voidLine)}
      </Button>
    </li>
  );
}

function VoidedLine({ line }: { line: OrderLine }) {
  const { tr } = useI18n();
  return (
    <li data-testid="pos-line-void-row" className="flex items-start gap-2 border-s-4 border-s-transparent px-2.5 py-2">
      <QtyMark qty={line.qty} tone="muted" />
      <span className="min-w-0 flex-1">
        <LineText line={line} muted />
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone="bad" icon={Ban}>
            {tr(LINE_STATUS_LABELS.void)}
          </Badge>
          {line.void?.reason ? <span className="min-w-0 truncate text-[15px] text-ink-2">{line.void.reason}</span> : null}
        </span>
      </span>
    </li>
  );
}

/* --------------------------------- totals --------------------------------- */

function CartTotals({ order, totals }: { order: Order; totals: OrderTotals }) {
  const { tr, num, L } = useI18n();
  const approver = order.discount ? findUser(order.discount.approvedBy) : undefined;
  const vat = useVat();
  // A rate is written as the settings and the receipt write it: 5%, 7.5%, 7.25% (never 7.50%).
  const pct = (value: number) => num(value, Number.isInteger(value) ? 0 : Number.isInteger(value * 10) ? 1 : 2);
  const rate = pct(totals.ratePct);
  const inclusive = vat.menuPricesIncludeVat && totals.ratePct > 0;
  const discountLabel =
    order.discount?.kind === 'percent' ? tr(m.discountPct, { pct: pct(order.discount.value) }) : tr(rc.discount);
  const list = (
    <dl className="border-t border-line px-3 pt-1.5 text-[15px] leading-6" data-testid="pos-cart-totals">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <div className="flex items-baseline gap-2">
          <dt className="text-ink-2">{tr(inclusive ? m.subtotalNet : m.subtotal)}</dt>
          <dd className="text-ink">
            <Money value={totals.subtotal} plain />
          </dd>
        </div>
        {totals.discount > 0 ? (
          <div className="flex items-baseline gap-2" data-testid="pos-cart-discount">
            <dt className="text-ink-2">
              {discountLabel}
              {/* Listed beside the subtotal, net of VAT: the discount dialog and the audit trail give it VAT included. */}
              {totals.ratePct > 0 ? <span className="text-ink-3"> ({tr(m.discountNet)})</span> : null}
            </dt>
            <dd>
              <Money value={-totals.discount} plain />
            </dd>
          </div>
        ) : null}
        {totals.ratePct > 0 ? (
          <div className="flex items-baseline gap-2">
            <dt className="text-ink-2">{tr(m.vatAdded, { rate })}</dt>
            <dd className="text-ink">
              <Money value={totals.vat} plain />
            </dd>
          </div>
        ) : null}
      </div>
      <div className="flex items-baseline justify-between gap-4">
        <dt className="text-lg font-semibold text-ink">
          {tr(m.total)} <span className="text-[15px] font-normal text-ink-2">{tr(common.omr)}</span>
        </dt>
        <dd className="text-2xl leading-8 font-bold text-ink" data-testid="pos-cart-total">
          <Money value={totals.total} plain />
        </dd>
      </div>
    </dl>
  );
  if (!order.discount) return list;
  // Who approved the discount, and why, stays on the bill for everyone who opens it.
  return (
    <>
      {list}
      <p className="flex min-w-0 items-center gap-1.5 px-3 text-[15px] leading-snug text-ink-2" data-testid="pos-cart-discount-by">
        <BadgePercent className="size-4 shrink-0 text-accent-ink" aria-hidden="true" />
        <span className="min-w-0 truncate">{approver ? tr(m.discountReason, { reason: order.discount.reason, name: L(approver) }) : order.discount.reason}</span>
      </p>
    </>
  );
}
