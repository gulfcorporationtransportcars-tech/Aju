/**
 * Everything about one order: who, where and when; its lines with sizes, modifiers and kitchen notes; the
 * kitchen and barista timings; totals; payments; the discount and its approver; and the trail of voids and
 * approvals. From here a receipt is reprinted on 80mm paper and a paid order is refunded.
 */
import { useMemo, useRef } from 'react';
import { Ban, BellRing, CheckCheck, ChefHat, Coffee, ExternalLink, Flame, Percent, Printer, Send, Trash2, Undo2, type LucideIcon } from 'lucide-react';
import { useAuditEntries } from '@/core/audit';
import { useHasRole } from '@/core/auth';
import { nowISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import { Alert, Badge, Button, cn, Drawer, KeyValue, LinkButton, Money, StatusPipeline } from '@/core/ui';
import {
  DELIVERY_CHANNEL_LABELS,
  LINE_STATUS_LABELS,
  ORDER_MODE_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  RESTAURANT_ROLES,
  STATION_LABELS,
  findBranch,
  findOrder,
  findShift,
  findTable,
  lineAmount,
  orderNeedsVoidApproval,
  orderTotals,
  rc,
  useRestaurant,
  type Order,
  type OrderLine,
  type Station,
} from '@/sectors/restaurant/data';
import { ReceiptDoc, RefundNoteDoc } from '../docs';
import { documentStatus, kitchenTimings, type TicketTiming } from '../lib';
import { m } from '../messages';
import { MODE_ICON, RowStatusBadge, SectionTitle, TENDER_ICON, staffBi, staffName } from './common';
import type { PrintJob } from './PrintHost';

const STATION_ICON: Record<Station, LucideIcon> = { kitchen: ChefHat, barista: Coffee };

export interface OrderDrawerProps {
  /** The order shown, or `null` when the drawer is closed. */
  order: Order | null;
  /** Path of the point of sale (open orders are worked there). */
  posPath: string;
  onClose: () => void;
  onPrint: (job: PrintJob) => void;
  /** Ask to void the order: discard, cancel or refund. */
  onVoid: (order: Order) => void;
}

export function OrderDrawer({ order: current, posPath, onClose, onPrint, onVoid }: OrderDrawerProps) {
  const { tr } = useI18n();
  const vat = useVat();
  const data = useRestaurant();
  const canRefund = useHasRole(RESTAURANT_ROLES.payments);
  const canCancel = useHasRole(RESTAURANT_ROLES.orders);
  // The drawer keeps showing the order while it slides out.
  const last = useRef(current);
  if (current) last.current = current;
  const order = current ?? last.current;

  const status = order ? documentStatus(order) : 'open';
  const branch = order ? findBranch(data, order.branchId) : undefined;
  const tableLabel = order ? findTable(data, order.tableId, order.branchId)?.label : undefined;

  const reprint = () => {
    if (!order?.receiptNo) return;
    onPrint({
      title: tr(m.receiptPreview, { number: order.receiptNo }),
      fileName: order.receiptNo,
      doc: (
        <ReceiptDoc
          order={order}
          branch={branch}
          vat={vat}
          cashier={order.cashierId ? staffBi(order.cashierId) : undefined}
          tableLabel={tableLabel}
          reprintedAt={nowISO()}
        />
      ),
    });
  };

  const printRefundNote = () => {
    if (!order?.refund) return;
    const number = order.receiptNo ?? order.number;
    onPrint({
      title: tr(m.refundNotePreview, { number }),
      fileName: `refund-${number}`,
      doc: (
        <RefundNoteDoc
          order={order}
          branch={branch}
          by={order.void ? staffBi(order.void.by) : undefined}
          approvedBy={order.void ? staffBi(order.void.approvedBy) : undefined}
        />
      ),
    });
  };

  const hasReceipt = !!order?.receiptNo && (status === 'paid' || status === 'refunded');

  return (
    <Drawer
      open={current !== null}
      onClose={onClose}
      width="lg"
      title={
        order ? (
          <span className="flex flex-wrap items-center gap-2">
            <span>{tr(rc.order)}</span>
            <span className="num">{order.number}</span>
            <RowStatusBadge status={status} />
          </span>
        ) : (
          ''
        )
      }
      description={order ? tr(m.ticket, { n: order.ticketNo }) : undefined}
      footer={
        order ? (
          <>
            {status === 'open' ? (
              <>
                {canCancel ? (
                  <Button size="lg" variant="danger" icon={orderNeedsVoidApproval(order) ? Ban : Trash2} onClick={() => onVoid(order)} data-testid="order-void">
                    {tr(orderNeedsVoidApproval(order) ? m.cancelOrder : m.discardOrder)}
                  </Button>
                ) : null}
                <LinkButton to={posPath} size="lg" icon={ExternalLink} flipIcon>
                  {tr(m.openInPos)}
                </LinkButton>
              </>
            ) : null}
            {status === 'paid' && canRefund ? (
              <Button size="lg" variant="danger" icon={Undo2} onClick={() => onVoid(order)} data-testid="order-refund">
                {tr(m.refundOrder)}
              </Button>
            ) : null}
            {status === 'refunded' ? (
              <Button size="lg" icon={Printer} onClick={printRefundNote} data-testid="order-refund-note">
                {tr(m.printRefundNote)}
              </Button>
            ) : null}
            {hasReceipt ? (
              <Button size="lg" variant="primary" icon={Printer} onClick={reprint} data-testid="order-reprint">
                {tr(m.reprintReceipt)}
              </Button>
            ) : null}
            <Button size="lg" onClick={onClose}>
              {tr(common.close)}
            </Button>
          </>
        ) : undefined
      }
    >
      {order ? <OrderBody order={order} tableLabel={tableLabel} /> : null}
    </Drawer>
  );
}

/* ---------------------------------- body ---------------------------------- */

function OrderBody({ order, tableLabel }: { order: Order; tableLabel?: string }) {
  const { tr, L, lang, money, dateTime, time, pct } = useI18n();
  const vat = useVat();
  const data = useRestaurant();
  const audits = useAuditEntries();
  const status = documentStatus(order);
  const totals = orderTotals(order, vat);
  const tickets = useMemo(() => kitchenTimings(order), [order]);
  const ModeIcon = MODE_ICON[order.mode];
  const shift = order.shiftId ? findShift(data, order.shiftId) : undefined;
  const refundShift = order.refund ? findShift(data, order.refund.shiftId) : undefined;
  const parent = order.parentOrderId ? findOrder(data, order.parentOrderId) : undefined;
  const mergedInto = order.mergedInto ? findOrder(data, order.mergedInto) : undefined;
  const trail = useMemo(
    () => audits.filter((entry) => entry.workspace === 'restaurant' && !!entry.entityId && (entry.entityId === order.number || entry.entityId === order.receiptNo)),
    [audits, order.number, order.receiptNo],
  );
  const voidedLines = order.lines.filter((line) => line.void);
  const discountDetail = order.discount ? (order.discount.kind === 'percent' ? pct(order.discount.value, Number.isInteger(order.discount.value) ? 0 : 1) : money(order.discount.value)) : '';
  const stamp = (at: string) => <span className="tabular">{dateTime(at)}</span>;

  return (
    <div className="flex flex-col gap-6" data-testid="order-detail">
      <section>
        <SectionTitle className="mb-2">{tr(m.orderFacts)}</SectionTitle>
        <KeyValue
          dense
          items={[
            {
              label: tr(m.orderType),
              value: (
                <span className="inline-flex items-center gap-1.5">
                  <ModeIcon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  {tr(ORDER_MODE_LABELS[order.mode])}
                </span>
              ),
            },
            ...(tableLabel ? [{ label: tr(rc.table), value: <span className="num">{tableLabel}</span> }] : []),
            ...(order.guests ? [{ label: tr(rc.guests), value: <span className="num">{order.guests}</span> }] : []),
            ...(order.customerName ? [{ label: tr(rc.customer), value: <span dir="auto">{order.customerName}</span> }] : []),
            ...(order.customerPhone ? [{ label: tr(rc.phone), value: <span className="num">{order.customerPhone}</span> }] : []),
            ...(order.carPlate ? [{ label: tr(rc.carPlate), value: <span className="num">{order.carPlate}</span> }] : []),
            ...(order.carDescription ? [{ label: tr(rc.carDescription), value: <span dir="auto">{order.carDescription}</span> }] : []),
            ...(order.channel ? [{ label: tr(rc.deliveryChannel), value: tr(DELIVERY_CHANNEL_LABELS[order.channel]) }] : []),
            ...(order.externalRef ? [{ label: tr(rc.externalRef), value: <span className="num">{order.externalRef}</span> }] : []),
            ...(order.deliveryAddress ? [{ label: tr(rc.deliveryAddress), value: <span dir="auto">{order.deliveryAddress}</span> }] : []),
            { label: tr(m.openedBy), value: staffName(order.waiterId, lang) },
            { label: tr(m.openedTime), value: stamp(order.openedAt) },
            ...(order.billPrintedAt ? [{ label: tr(m.billPrinted), value: stamp(order.billPrintedAt) }] : []),
            ...(order.receiptNo ? [{ label: tr(rc.receiptNo), value: <span className="num">{order.receiptNo}</span> }] : []),
            ...(order.paidAt ? [{ label: tr(m.paidTime), value: stamp(order.paidAt) }] : []),
            ...(order.cashierId ? [{ label: tr(rc.cashier), value: staffName(order.cashierId, lang) }] : []),
            ...(shift ? [{ label: tr(rc.shift), value: <span className="num">{shift.number}</span> }] : []),
            ...(parent ? [{ label: tr(m.splitFrom), value: <span className="num">{parent.number}</span> }] : []),
            ...(order.status === 'void' && !order.refund && order.voidedAt ? [{ label: tr(m.voidedTime), value: stamp(order.voidedAt) }] : []),
          ]}
        />
        {order.note ? (
          <p className="mt-3 rounded-md bg-sunken px-3 py-2 text-sm text-ink">
            <span className="text-ink-2">{tr(m.orderNote)}: </span>
            <span dir="auto">{order.note}</span>
          </p>
        ) : null}
      </section>

      {status === 'refunded' && order.refund && order.void ? (
        <Alert tone="warn" icon={Undo2} title={tr(m.refundedBlock)}>
          <div className="flex flex-col gap-1">
            <p className="tabular">{dateTime(order.refund.at)}</p>
            <p>
              {tr(rc.reason)}: <span dir="auto">{order.void.reason}</span>
            </p>
            <p>{tr(m.voidBy, { by: staffName(order.void.by, lang), approver: staffName(order.void.approvedBy, lang) })}</p>
            <p>
              {tr(m.refundBreakdown)}:{' '}
              {PAYMENT_METHODS.filter((method) => order.refund![method] > 0).map((method, index) => (
                <span key={method}>
                  {index > 0 ? (lang === 'ar' ? '، ' : ', ') : ''}
                  {tr(PAYMENT_METHOD_LABELS[method])} <Money value={order.refund![method]} tone="none" strong />
                </span>
              ))}
            </p>
            <p>{tr(order.refund.restocked ? m.stockReturned : m.stockWrittenOff)}</p>
            {refundShift ? <p>{tr(m.refundShift, { number: refundShift.number })}</p> : null}
          </div>
        </Alert>
      ) : null}
      {status === 'cancelled' && order.void ? (
        <Alert tone="bad" icon={Ban} title={tr(m.cancelledBlock)}>
          <div className="flex flex-col gap-1">
            <p className="tabular">{dateTime(order.void.at)}</p>
            <p>
              {tr(rc.reason)}: <span dir="auto">{order.void.reason}</span>
            </p>
            <p>{tr(m.voidBy, { by: staffName(order.void.by, lang), approver: staffName(order.void.approvedBy, lang) })}</p>
          </div>
        </Alert>
      ) : null}
      {status === 'discarded' ? <Alert tone="neutral" icon={Trash2} title={tr(m.discardedBlock)} /> : null}
      {status === 'merged' ? <Alert tone="neutral" title={tr(m.mergedBlock, { number: mergedInto?.number ?? '' })} /> : null}

      <section>
        <SectionTitle className="mb-2">{tr(m.linesTitle)}</SectionTitle>
        {order.lines.length === 0 ? (
          <p className="text-sm text-ink-2">{tr(m.noLines)}</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {order.lines.map((line) => (
              <LineRow key={line.id} line={line} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle className="mb-2">{tr(m.kitchenTimings)}</SectionTitle>
        {tickets.length === 0 ? (
          <p className="text-sm text-ink-2">{tr(m.noTickets)}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {tickets.map((ticket) => (
              <TicketRow key={ticket.key} ticket={ticket} orderCancelled={status === 'cancelled'} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle className="mb-1">{tr(m.totalsTitle)}</SectionTitle>
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(totals.ratePct > 0 ? m.subtotalNet : common.subtotal), value: <Money value={totals.subtotal} tone="none" /> },
            ...(totals.discount > 0
              ? [
                  {
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <Percent className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                        {discountDetail ? tr(m.discountLine, { detail: discountDetail }) : tr(common.discount)}
                      </span>
                    ),
                    value: <Money value={-totals.discount} tone="none" />,
                  },
                ]
              : []),
            ...(totals.ratePct > 0 ? [{ label: tr(common.vatPct, { rate: totals.ratePct }), value: <Money value={totals.vat} tone="none" /> }] : []),
            { label: <span className="font-semibold text-ink">{tr(common.total)}</span>, value: <Money value={totals.total} tone="none" strong className="text-base" /> },
          ]}
        />
      </section>

      <section>
        <SectionTitle className="mb-1">{tr(m.paymentsTitle)}</SectionTitle>
        {order.payments.length === 0 ? (
          <p className="text-sm text-ink-2">{tr(m.noPayments)}</p>
        ) : (
          <KeyValue
            columns={1}
            dense
            items={order.payments.map((payment) => {
              const Icon = TENDER_ICON[payment.method];
              return {
                label: (
                  <span className="flex flex-col">
                    <span className="inline-flex items-center gap-1.5 text-ink">
                      <Icon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                      {tr(PAYMENT_METHOD_LABELS[payment.method])}
                      {payment.part ? <span className="text-ink-2">{`(${tr(m.guestPart, { n: payment.part })})`}</span> : null}
                    </span>
                    {payment.method === 'cash' && payment.tendered !== undefined ? (
                      <span>{tr(m.tenderedChange, { tendered: money(payment.tendered), change: money(payment.change ?? 0) })}</span>
                    ) : null}
                    {payment.reference ? (
                      <span>
                        {tr(common.reference)} <span className="num">{payment.reference}</span>
                      </span>
                    ) : null}
                  </span>
                ),
                value: <Money value={payment.amount} tone="none" strong />,
              };
            })}
          />
        )}
      </section>

      <section>
        <SectionTitle className="mb-2">{tr(m.auditTitle)}</SectionTitle>
        {!order.discount && voidedLines.length === 0 && trail.length === 0 ? (
          <p className="text-sm text-ink-2">{tr(m.noAudit)}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {order.discount ? (
              <div className="rounded-lg border border-line px-3 py-2.5 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                  <Badge tone="accent" icon={Percent}>
                    {tr(m.discountFlag)}
                  </Badge>
                  {tr(m.discountApproved, { detail: discountDetail })}
                </p>
                <p className="mt-1 text-ink-2">
                  <span dir="auto">{order.discount.reason}</span>
                  {lang === 'ar' ? '، ' : ', '}
                  {tr(m.paperApprovedBy)} {staffName(order.discount.approvedBy, lang)}
                  {lang === 'ar' ? '، ' : ', '}
                  <span className="num">{time(order.discount.at)}</span>
                </p>
              </div>
            ) : null}
            {voidedLines.map((line) => (
              <div key={line.id} className="rounded-lg border border-line px-3 py-2.5 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                  <Badge tone="bad" icon={Ban}>
                    {tr(rc.voidLine)}
                  </Badge>
                  <span>
                    <span className="num">{line.qty}</span> × {L(line)}
                  </span>
                  <Money value={lineAmount(line)} tone="none" />
                </p>
                <p className="mt-1 text-ink-2">
                  <span dir="auto">{line.void!.reason}</span>
                </p>
                <p className="text-ink-2">
                  {tr(m.lineVoidedBy, { approver: staffName(line.void!.approvedBy, lang), by: staffName(line.void!.by, lang), time: time(line.void!.at) })}
                </p>
              </div>
            ))}
            {trail.length > 0 ? (
              <div>
                <p className="mb-1 text-[13px] font-medium text-ink-2">{tr(m.auditEntries)}</p>
                <ol className="flex flex-col divide-y divide-line rounded-lg border border-line text-sm">
                  {trail.map((entry) => (
                    <li key={entry.seq} className="px-3 py-2">
                      <p className="text-ink" dir="auto">
                        {L(entry, 'summary')}
                      </p>
                      <p className="text-[13px] text-ink-2">
                        <span className="tabular">{dateTime(entry.at)}</span> {L(entry, 'actorName')}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------------------------------- lines --------------------------------- */

function LineRow({ line }: { line: OrderLine }) {
  const { tr, L, lang, money, amount } = useI18n();
  const voided = line.status === 'void';
  const size = line.size ? L(line.size) : '';
  return (
    <li className="flex items-start justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <p className={cn('text-sm font-medium text-ink', voided && 'text-ink-3 line-through')}>
          <span className="num">{line.qty}</span> × {L(line)}
          {size ? ` (${size})` : ''}
        </p>
        {line.modifiers.length > 0 ? (
          <p className="text-[13px] text-ink-2">
            {line.modifiers.map((modifier, index) => (
              <span key={modifier.optionId}>
                {index > 0 ? (lang === 'ar' ? '، ' : ', ') : ''}
                {L(modifier)}
                {modifier.price > 0 ? <span className="num">{` +${amount(modifier.price)}`}</span> : null}
              </span>
            ))}
          </p>
        ) : null}
        {line.note ? (
          <p className="text-[13px] text-ink-2">
            {tr(rc.kitchenNote)}: <span dir="auto">{line.note}</span>
          </p>
        ) : null}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
          <Badge size="sm" tone={voided ? 'bad' : line.status === 'draft' ? 'accent' : 'neutral'} icon={voided ? Ban : false}>
            {tr(LINE_STATUS_LABELS[line.status])}
          </Badge>
          {line.qty > 1 ? <span>{tr(m.each, { price: money(line.unitPrice) })}</span> : null}
        </p>
      </div>
      <Money value={lineAmount(line)} tone="none" className={cn('shrink-0 text-sm font-medium', voided && 'text-ink-3 line-through')} />
    </li>
  );
}

/* --------------------------------- tickets -------------------------------- */

const STAGE_STEP = { sent: 'sent', preparing: 'started', ready: 'ready', served: 'served' } as const;

function TicketRow({ ticket, orderCancelled }: { ticket: TicketTiming; orderCancelled: boolean }) {
  const { tr, time, num } = useI18n();
  const Icon = STATION_ICON[ticket.station];
  const units = ticket.lines.reduce((sum, line) => sum + line.qty, 0);
  const prepMinutes = ticket.prepSeconds !== undefined ? Math.round(ticket.prepSeconds / 60) : null;
  return (
    <li className="rounded-lg border border-line px-3 py-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 text-sm font-medium text-ink">
          <Icon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
          {tr(STATION_LABELS[ticket.station])}
          <span className="font-normal text-ink-2">{tr(m.ticketItems, { n: num(units) })}</span>
        </p>
        {ticket.stage === 'void' ? (
          <Badge tone="bad" icon={Ban}>
            {tr(m.ticketCancelled)}
          </Badge>
        ) : orderCancelled && (ticket.stage === 'sent' || ticket.stage === 'preparing') ? (
          <Badge tone="bad" icon={Ban}>
            {tr(m.ticketCancelledWithOrder)}
          </Badge>
        ) : prepMinutes !== null ? (
          <Badge tone={ticket.late ? 'warn' : 'good'}>{tr(ticket.late ? m.late : m.onTime)}</Badge>
        ) : null}
      </div>
      {ticket.stage === 'void' ? null : (
        <StatusPipeline
          size="sm"
          label={tr(m.ticketSteps)}
          current={STAGE_STEP[ticket.stage]}
          tone={ticket.stage === 'served' ? 'good' : 'accent'}
          steps={[
            { id: 'sent', label: tr(m.stageSent), caption: time(ticket.sentAt), icon: Send },
            { id: 'started', label: tr(m.stageStarted), caption: ticket.startedAt ? time(ticket.startedAt) : undefined, icon: Flame },
            { id: 'ready', label: tr(m.stageReady), caption: ticket.readyAt ? time(ticket.readyAt) : undefined, icon: BellRing },
            { id: 'served', label: tr(m.stageServed), caption: ticket.servedAt ? time(ticket.servedAt) : undefined, icon: CheckCheck },
          ]}
        />
      )}
      <p className="mt-2 text-[13px] text-ink-2">
        {prepMinutes !== null ? tr(m.prepTook, { minutes: num(prepMinutes), target: num(ticket.targetMinutes) }) : tr(m.prepTarget, { target: num(ticket.targetMinutes) })}
      </p>
    </li>
  );
}
