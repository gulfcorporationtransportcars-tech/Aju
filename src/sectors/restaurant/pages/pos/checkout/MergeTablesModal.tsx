/**
 * Merge or move a table's order. Merge: another table's open bills (or another bill of this table after a
 * split) move onto this bill and that table becomes free. Move: the guests and their bills move to a free table.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRightLeft, Armchair, BadgePercent, Clock3, GitMerge, ReceiptText, UsersRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import { Alert, Badge, Button, cn, EmptyState, Modal, Money, SegmentedControl, useToast } from '@/core/ui';
import {
  errorMessage,
  findOrder,
  mergeOrders,
  moveOrderToTable,
  orderTotals,
  tableStates,
  TABLE_ZONE_LABELS,
  TABLE_ZONES,
  useRestaurantQuery,
  type MergeError,
  type MoveTableError,
  type Order,
  type TableState,
} from '@/sectors/restaurant/data';
import { countLabel, GUEST_FORMS, SEAT_FORMS } from '../lib';
import { anyDiscount, freeTables, mergeCandidates } from './lib';
import { m } from './messages';
import { BILL_FORMS, OrderHeading } from './parts';
import type { CheckoutDialogProps } from './types';

type Tab = 'merge' | 'move';

type Choice = { kind: 'table'; tableId: string } | { kind: 'bill'; orderId: string; n: number } | { kind: 'free'; tableId: string };

export function MergeTablesModal({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const live = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const branchId = live?.branchId;
  const tables = useRestaurantQuery((data) => (branchId ? tableStates(data, branchId, vat) : []), [branchId, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);
  const [tab, setTab] = useState<Tab>('merge');
  const [pick, setPick] = useState<Choice | null>(null);
  const [refusal, setRefusal] = useState<MergeError | MoveTableError | null>(null);
  // The order and its table as they were when the change went through: the dialog keeps showing them while it closes.
  const [settled, setSettled] = useState<{ order: Order; tables: TableState[] } | null>(null);

  const order = settled?.order ?? live;
  const floor = settled?.tables ?? tables;
  const own = order?.tableId ? floor.find((state) => state.table.id === order.tableId) : undefined;
  const zones = useMemo(() => TABLE_ZONES.map((zone) => ({ zone, tables: freeTables(floor).filter((state) => state.table.zone === zone) })).filter((group) => group.tables.length > 0), [floor]);

  if (!order || order.status !== 'open' || order.mode !== 'dine_in' || !own) {
    const code = !order ? 'order_not_found' : order.status !== 'open' ? 'order_not_open' : 'not_dine_in';
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.moveTab)}
        size="md"
        footer={
          <Button size="touch" variant="primary" onClick={onClose}>
            {tr(common.close)}
          </Button>
        }
      >
        <Alert tone="warn">{tr(errorMessage(code))}</Alert>
      </Modal>
    );
  }

  const label = own.table.label;
  const siblings = own.orders.map((bill, index) => ({ bill, n: index + 1 })).filter(({ bill }) => bill.id !== order.id);
  const others = mergeCandidates(floor, order.tableId);
  const blockedHere = !!order.discount;
  // Everyone seated with this order (its split bills included) moves together.
  const party = own.guests;

  const finish = (message: string) => {
    setSettled({ order, tables });
    toast.success(message);
    onClose();
  };

  const confirm = () => {
    if (!pick) return;
    setRefusal(null);
    if (pick.kind === 'free') {
      const target = floor.find((state) => state.table.id === pick.tableId);
      const result = moveOrderToTable(order.id, pick.tableId);
      if (!result.ok) return setRefusal(result.error);
      return finish(tr(m.moved, { label: target?.table.label ?? '' }));
    }
    if (pick.kind === 'bill') {
      const result = mergeOrders(order.id, pick.orderId);
      if (!result.ok) return setRefusal(result.error);
      return finish(tr(m.mergedBill, { n: pick.n }));
    }
    const source = floor.find((state) => state.table.id === pick.tableId);
    if (!source) return setRefusal('order_not_found');
    // Every open bill of the other table joins this bill, so that table is free afterwards.
    let merged = 0;
    for (const bill of source.orders) {
      const result = mergeOrders(order.id, bill.id);
      if (!result.ok) {
        if (merged === 0) return setRefusal(result.error);
        toast.warn(tr(m.partialMerge, { label: source.table.label, error: tr(errorMessage(result.error)) }));
        setSettled({ order, tables });
        return onClose();
      }
      merged += 1;
    }
    return finish(tr(m.mergedTable, { label: source.table.label }));
  };

  const pickedTable = pick && pick.kind !== 'bill' ? floor.find((state) => state.table.id === pick.tableId) : undefined;
  const confirmLabel = !pick
    ? tr(m.chooseFirst)
    : pick.kind === 'free'
      ? tr(m.moveTo, { label: pickedTable?.table.label ?? '' })
      : pick.kind === 'bill'
        ? tr(m.mergeBillInto, { n: pick.n })
        : tr(m.mergeTableInto, { label: pickedTable?.table.label ?? '' });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={tr(m.mergeTitle, { label })}
      footer={
        <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 sm:flex sm:justify-end">
          <Button size="touch" onClick={onClose} className="px-4">
            {tr(common.cancel)}
          </Button>
          <Button size="touch" variant="primary" icon={tab === 'merge' ? GitMerge : ArrowRightLeft} disabled={!pick} onClick={confirm} className="px-5" data-testid="merge-confirm">
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-4" data-testid="merge">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <OrderHeading order={order} tableLabel={label} className="min-w-[14rem] flex-1" />
          <SegmentedControl
            size="touch"
            label={tr(m.mergeTitle, { label })}
            value={tab}
            onChange={(next) => {
              setTab(next);
              setPick(null);
              setRefusal(null);
            }}
            options={[
              { value: 'merge', label: tr(m.mergeTab), icon: GitMerge, testId: 'merge-tab-merge' },
              { value: 'move', label: tr(m.moveTab), icon: ArrowRightLeft, testId: 'merge-tab-move' },
            ]}
            className="w-full sm:w-auto"
          />
        </div>

        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

        {tab === 'merge' ? (
          <>
            <p className="text-[15px] leading-snug text-ink-2">{tr(m.mergeHint)}</p>
            {blockedHere ? <Alert tone="warn">{tr(m.mergeNeedsNoDiscount)}</Alert> : null}

            {siblings.length > 0 ? (
              <section className="flex flex-col gap-2" aria-label={tr(m.otherBills)}>
                <h3 className="text-base font-semibold text-ink">{tr(m.otherBills)}</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {siblings.map(({ bill, n }) => (
                    <Tile
                      key={bill.id}
                      selected={pick?.kind === 'bill' && pick.orderId === bill.id}
                      disabled={blockedHere || !!bill.discount}
                      onClick={() => setPick({ kind: 'bill', orderId: bill.id, n })}
                      title={tr(m.billN, { n })}
                      testId="merge-bill"
                    >
                      <BillFacts orders={[bill]} total={orderTotals(bill, vat).total} />
                    </Tile>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="flex flex-col gap-2" aria-label={tr(m.otherTables)}>
              {siblings.length > 0 ? <h3 className="text-base font-semibold text-ink">{tr(m.otherTables)}</h3> : null}
              {others.length === 0 ? (
                <EmptyState icon={UsersRound} title={tr(m.noOtherTables)} className="rounded-xl border border-dashed border-line py-8" />
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="merge-tables">
                  {others.map((state) => {
                    const discounted = anyDiscount(state.orders);
                    return (
                      <Tile
                        key={state.table.id}
                        selected={pick?.kind === 'table' && pick.tableId === state.table.id}
                        disabled={blockedHere || discounted}
                        onClick={() => setPick({ kind: 'table', tableId: state.table.id })}
                        title={tr(m.tableN, { label: state.table.label })}
                        subtitle={tr(TABLE_ZONE_LABELS[state.table.zone])}
                        testId="merge-table"
                      >
                        <BillFacts orders={state.orders} guests={state.guests} total={state.total} />
                        {discounted ? (
                          <Badge tone="warn" icon={BadgePercent} className="mt-1 self-start">
                            {tr(m.hasDiscount)}
                          </Badge>
                        ) : null}
                      </Tile>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : (
          <>
            <p className="text-[15px] leading-snug text-ink-2">{tr(m.moveHint)}</p>
            {zones.length === 0 ? (
              <EmptyState icon={Armchair} title={tr(m.noFreeTables)} className="rounded-xl border border-dashed border-line py-8" />
            ) : (
              zones.map((group) => (
                <section key={group.zone} className="flex flex-col gap-2" aria-label={tr(TABLE_ZONE_LABELS[group.zone])}>
                  <h3 className="text-base font-semibold text-ink">{tr(TABLE_ZONE_LABELS[group.zone])}</h3>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6" data-testid="move-tables">
                    {group.tables.map((state) => (
                      <Tile
                        key={state.table.id}
                        selected={pick?.kind === 'free' && pick.tableId === state.table.id}
                        onClick={() => setPick({ kind: 'free', tableId: state.table.id })}
                        title={state.table.label}
                        titleLtr
                        testId="move-table"
                      >
                        <span className="flex items-center gap-1 text-[15px] text-ink-2">
                          <Armchair className="size-4 shrink-0" aria-hidden="true" />
                          {countLabel(state.table.seats, SEAT_FORMS, lang)}
                        </span>
                        {state.table.seats < party ? (
                          <Badge tone="warn" className="mt-1">
                            {tr(m.fewerSeats)}
                          </Badge>
                        ) : null}
                      </Tile>
                    ))}
                  </div>
                </section>
              ))
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Tile({
  selected,
  disabled = false,
  onClick,
  title,
  titleLtr = false,
  subtitle,
  testId,
  children,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
  titleLtr?: boolean;
  subtitle?: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        'flex min-h-20 min-w-0 flex-col items-start gap-0.5 rounded-xl border-2 px-3 py-2.5 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        selected ? 'border-accent bg-accent-soft' : 'border-line bg-surface not-disabled:hover:border-line-strong not-disabled:active:bg-sunken',
      )}
    >
      <span className={cn('text-lg leading-tight font-semibold text-ink', titleLtr && 'num')}>{title}</span>
      {subtitle ? <span className="text-[15px] text-ink-2">{subtitle}</span> : null}
      {children}
    </button>
  );
}

/** Guests, total, bills and the time the party sat down. */
function BillFacts({ orders, guests, total }: { orders: readonly Order[]; guests?: number; total: number }) {
  const { lang, time } = useI18n();
  const seated = guests ?? orders.reduce((sum, order) => sum + (order.guests ?? 0), 0);
  const opened = orders.reduce((first, order) => (order.openedAt < first ? order.openedAt : first), orders[0]?.openedAt ?? '');
  return (
    <span className="flex w-full flex-col gap-0.5 text-[15px] text-ink-2">
      <Money value={total} strong tone="none" className="text-base text-ink" />
      <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        {seated > 0 ? (
          <span className="flex items-center gap-1">
            <UsersRound className="size-4 shrink-0" aria-hidden="true" />
            {countLabel(seated, GUEST_FORMS, lang)}
          </span>
        ) : null}
        {orders.length > 1 ? (
          <span className="flex items-center gap-1">
            <ReceiptText className="size-4 shrink-0" aria-hidden="true" />
            {countLabel(orders.length, BILL_FORMS, lang)}
          </span>
        ) : null}
        {opened ? (
          <span className="flex items-center gap-1">
            <Clock3 className="size-4 shrink-0" aria-hidden="true" />
            <span className="num">{time(opened)}</span>
          </span>
        ) : null}
      </span>
    </span>
  );
}
