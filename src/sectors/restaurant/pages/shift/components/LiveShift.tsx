/**
 * The open shift: who opened the drawer and when, the running sales the data layer allows before close
 * (receipts, sales, tenders, order types, voids and refunds — never the expected cash) and the cash movements.
 *
 * The count is blind for the cashier: with the cash takings, the sales totals, the card and app takings or the
 * refund amounts in front of them (and the day's total on the orders register) the expected cash is simple
 * arithmetic. A cashier sees the receipts, guests and refunds as counts, the receipts by order type and the
 * voids; a manager sees every figure.
 */
import { EyeOff, Lock, Printer, ReceiptText } from 'lucide-react';
import { useCurrentUser } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useNow } from '@/core/lib/hooks';
import { Alert, Avatar, Badge, Button, DataTable, EmptyState, IconButton, KeyValue, LinkButton, Money, Panel, StatTile, type Column } from '@/core/ui';
import {
  CASH_MOVEMENT_LABELS,
  ORDER_MODES,
  ORDER_MODE_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  SHIFT_STATUS_LABELS,
  rc,
  type CashMovement,
  type CashMovementKind,
  type Shift,
  type ShiftTotals,
} from '@/sectors/restaurant/data';
import { minutesBetween, movementTotals } from '../lib';
import { m } from '../messages';
import { INLINE_ICON, MODE_ICON, MOVEMENT_LOOK, TENDER_ICON, staffName } from './common';

export interface LiveShiftProps {
  shift: Shift;
  /** Running totals of the shift (`shiftRunningTotals`) — they hold no cash expectation. */
  totals: ShiftTotals;
  openOrders: number;
  openOrdersPath: string;
  onMovement: (kind: CashMovementKind) => void;
  onPrintSlip: (movement: CashMovement) => void;
  onClose: () => void;
  /** Hide every figure the expected cash could be worked out from (the cashier's view). */
  blind?: boolean;
}

const MOVEMENT_BUTTON = { drop: m.drop, pay_out: m.payOut, pay_in: m.payIn } as const;
/** Cash out first (drop, pay-out), then cash in. */
const MOVEMENT_ORDER: readonly CashMovementKind[] = ['drop', 'pay_out', 'pay_in'];

export function LiveShift({ shift, totals, openOrders, openOrdersPath, onMovement, onPrintSlip, onClose, blind = false }: LiveShiftProps) {
  const { tr, lang, num, money, dateTime, time, duration } = useI18n();
  const user = useCurrentUser();
  // The duration of the shift ("5h 12m"): a tick a minute is enough.
  const now = useNow(60_000);
  const cashier = staffName(shift.cashierId, lang);
  const movements = movementTotals(shift.movements);
  const tendersTotal = totals.tenders.cash + totals.tenders.card + totals.tenders.delivery_app;
  const receiptsIssued = totals.receiptsIssued ?? totals.orders;
  const nothingVoided = totals.voidedLines.count + totals.voidedOrders.count + totals.refunds.count === 0;

  const movementColumns: Column<CashMovement>[] = [
    { key: 'time', header: tr(m.colTime), cell: (row) => <span className="num">{time(row.at)}</span>, sortValue: (row) => row.at },
    {
      key: 'kind',
      header: tr(m.movementKind),
      cell: (row) => (
        <Badge tone={MOVEMENT_LOOK[row.kind].tone} icon={MOVEMENT_LOOK[row.kind].icon}>
          {tr(CASH_MOVEMENT_LABELS[row.kind])}
        </Badge>
      ),
      sortValue: (row) => row.kind,
    },
    { key: 'amount', header: tr(m.paperAmount), align: 'end', cell: (row) => <Money value={row.amount} plain tone="none" />, sortValue: (row) => row.amount },
    { key: 'reason', header: tr(rc.reason), cell: (row) => <span dir="auto">{row.reason}</span>, className: 'min-w-40' },
    { key: 'by', header: tr(m.recordedBy), cell: (row) => staffName(row.by, lang), hideBelow: 'md' },
    {
      key: 'slip',
      header: tr(m.printSlip),
      align: 'end',
      cell: (row) => (
        <IconButton
          icon={Printer}
          size="lg"
          className="size-12"
          label={tr(m.printSlipFor, { kind: tr(CASH_MOVEMENT_LABELS[row.kind]), time: time(row.at) })}
          onClick={() => onPrintSlip(row)}
        />
      ),
    },
  ];

  return (
    // `relative`: visually hidden text (table captions) stays inside the page's scroll area instead of stretching the document.
    <div className="relative flex flex-col gap-4" data-testid="live-shift">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={cashier} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="num text-lg font-semibold text-ink" data-testid="shift-number">
                  {shift.number}
                </span>
                <Badge tone="good">{tr(SHIFT_STATUS_LABELS.open)}</Badge>
              </div>
              <p className="truncate text-sm text-ink-2">{cashier}</p>
            </div>
          </div>
          <Button size="touch" variant="primary" icon={Lock} onClick={onClose} data-testid="close-shift">
            {tr(rc.closeShift)}
          </Button>
        </div>
        <KeyValue
          className="mt-4 border-t border-line pt-4"
          columns={3}
          dense
          items={[
            { label: tr(m.openedAt), value: <span className="tabular">{dateTime(shift.openedAt)}</span> },
            { label: tr(m.duration), value: duration(minutesBetween(shift.openedAt, now)) },
            { label: tr(rc.openingFloat), value: <Money value={shift.openingFloat} tone="none" /> },
          ]}
        />
      </Panel>

      {user && user.employeeId !== shift.cashierId ? <Alert tone="info">{tr(m.notYourShift, { name: cashier })}</Alert> : null}

      <section aria-label={tr(m.runningFigures)} className="grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="shift-running">
        {blind ? (
          <>
            <StatTile label={tr(m.receiptsIssued)} value={num(receiptsIssued)} hint={tr(m.blindReceiptsHint)} icon={ReceiptText} />
            <StatTile label={tr(rc.guests)} value={num(totals.guests)} hint={tr(m.blindGuestsHint)} />
            <StatTile label={tr(rc.refunds)} value={num(totals.refunds.count)} hint={tr(m.blindRefundsHint)} />
            <StatTile label={tr(m.blindCashTile)} value={tr(m.blindCashValue)} hint={tr(m.blindCashHint)} icon={EyeOff} />
          </>
        ) : (
          <>
            <StatTile
              label={tr(m.receipts)}
              value={num(totals.orders)}
              hint={
                totals.refunds.count > 0
                  ? tr(m.receiptsRefundedHint, { issued: num(receiptsIssued), refunded: num(totals.refunds.count) })
                  : tr(m.receiptsHint, { guests: num(totals.guests) })
              }
              icon={ReceiptText}
            />
            <StatTile label={tr(rc.grossSales)} value={<Money value={totals.grossSales} tone="none" />} hint={tr(m.grossSalesHint)} />
            <StatTile
              label={tr(rc.netSales)}
              value={<Money value={totals.netSales} tone="none" />}
              hint={
                totals.refunds.count > 0
                  ? tr(m.netSalesRefundHint, { discounts: money(totals.discounts), refunds: money(totals.refunds.net ?? 0) })
                  : totals.discounts > 0
                    ? tr(m.netSalesHint, { discounts: money(totals.discounts) })
                    : tr(m.netSalesNoDiscount)
              }
            />
            <StatTile label={tr(m.totalInclVat)} value={<Money value={totals.total} tone="none" />} hint={tr(m.totalCollectedHint, { vat: money(totals.vat) })} />
          </>
        )}
      </section>

      <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {/* Not for the cashier: the card and app takings and the day's total on the orders register give the cash away. */}
        {blind ? null : (
          <Panel title={tr(m.salesByTender)} subtitle={tr(m.salesByTenderSub)}>
            <KeyValue
              columns={1}
              dense
              items={[
                ...PAYMENT_METHODS.map((method) => {
                  const Icon = TENDER_ICON[method];
                  return {
                    label: (
                      <>
                        <Icon className={INLINE_ICON} aria-hidden="true" />
                        {tr(PAYMENT_METHOD_LABELS[method])}
                      </>
                    ),
                    value: <Money value={totals.tenders[method]} tone="none" />,
                  };
                }),
                { label: <span className="font-semibold text-ink">{tr(m.totalCollected)}</span>, value: <Money value={tendersTotal} tone="none" strong /> },
                ...(totals.refunds.total > 0
                  ? [
                      { label: tr(m.refundedOut), value: <Money value={-totals.refunds.total} tone="none" /> },
                      {
                        label: <span className="font-semibold text-ink">{tr(m.netCollected)}</span>,
                        value: <Money value={tendersTotal - totals.refunds.total} tone="none" strong />,
                      },
                    ]
                  : []),
              ]}
            />
          </Panel>
        )}

        <Panel title={tr(m.ordersByMode)} subtitle={blind ? undefined : tr(m.averageTicketLine, { amount: money(totals.averageTicket) })}>
          <KeyValue
            columns={1}
            dense
            items={ORDER_MODES.map((mode) => {
              const Icon = MODE_ICON[mode];
              return {
                label: (
                  <>
                    <Icon className={INLINE_ICON} aria-hidden="true" />
                    {tr(ORDER_MODE_LABELS[mode])}
                    {blind ? null : <span className="num text-ink-3">{` (${totals.byMode[mode].orders})`}</span>}
                  </>
                ),
                value: blind ? <span className="num">{num(totals.byMode[mode].orders)}</span> : <Money value={totals.byMode[mode].total} tone="none" />,
              };
            })}
          />
        </Panel>

        <Panel title={tr(m.voidsAndRefunds)} subtitle={nothingVoided ? tr(m.nothingYet) : undefined} className={blind ? undefined : 'md:col-span-2 2xl:col-span-1'}>
          <KeyValue
            columns={1}
            dense
            items={[
              {
                label: (
                  <>
                    {tr(m.voidedLines)} <span className="num text-ink-3">{`(${totals.voidedLines.count})`}</span>
                  </>
                ),
                value: <Money value={totals.voidedLines.amount} tone="none" />,
              },
              {
                label: (
                  <>
                    {tr(m.cancelledOrders)} <span className="num text-ink-3">{`(${totals.voidedOrders.count})`}</span>
                  </>
                ),
                value: <Money value={totals.voidedOrders.amount} tone="none" />,
              },
              {
                label: (
                  <>
                    {tr(rc.refunds)} {blind ? null : <span className="num text-ink-3">{`(${totals.refunds.count})`}</span>}
                  </>
                ),
                // A refund may be paid in cash: its amount would give the cash away.
                value: blind ? <span className="num">{num(totals.refunds.count)}</span> : <Money value={totals.refunds.total} tone="none" />,
              },
              {
                label: tr(rc.discounts),
                value: <Money value={totals.discounts} tone="none" />,
              },
            ]}
          />
        </Panel>
      </div>

      <Panel
        title={tr(m.cashMovements)}
        subtitle={tr(m.cashMovementsSub)}
        padding="none"
        actions={MOVEMENT_ORDER.map((kind) => (
          <Button key={kind} size="lg" icon={MOVEMENT_LOOK[kind].icon} onClick={() => onMovement(kind)} data-testid={`movement-${kind}`}>
            {tr(MOVEMENT_BUTTON[kind])}
          </Button>
        ))}
      >
        {shift.movements.length === 0 ? (
          <EmptyState icon={MOVEMENT_LOOK.drop.icon} title={tr(m.noMovements)} description={tr(m.noMovementsBody)} className="px-4 py-8" />
        ) : (
          <>
            <dl aria-label={tr(m.movementTotalsLabel)} className="grid grid-cols-3 gap-x-4 border-b border-line px-4 py-3">
              {MOVEMENT_ORDER.map((kind) => (
                <div key={kind} className="min-w-0">
                  <dt className="text-[13px] text-ink-2">{tr({ drop: m.cashDrops, pay_out: m.payOuts, pay_in: m.payIns }[kind])}</dt>
                  <dd className="text-[15px] font-semibold text-ink">
                    <Money value={movements[kind]} tone="none" />
                  </dd>
                </div>
              ))}
            </dl>
            <DataTable
              bare
              caption={tr(m.cashMovements)}
              columns={movementColumns}
              rows={shift.movements}
              rowKey={(row) => row.id}
              initialSort={{ key: 'time', dir: 'desc' }}
              pageSize={10}
            />
          </>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Alert tone="neutral" icon={EyeOff} title={tr(m.blindNotice)}>
          {tr(m.blindNoticeBody)}
        </Alert>
        {openOrders > 0 ? (
          <Alert
            tone="info"
            title={openOrders === 1 ? tr(m.openOrdersOne) : tr(m.openOrdersNotice, { n: openOrders })}
            action={
              <LinkButton to={openOrdersPath} size="lg">
                {tr(m.seeOpenOrders)}
              </LinkButton>
            }
          >
            {tr(m.openOrdersBody)}
          </Alert>
        ) : null}
      </div>
    </div>
  );
}
