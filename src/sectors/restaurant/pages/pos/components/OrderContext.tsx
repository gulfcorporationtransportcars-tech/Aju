/**
 * The order-context region: where the next order comes from. Dine-in shows the floor (map or list); takeaway,
 * drive-up and delivery show a "new order" button and the queue of their open orders.
 *
 * It is drawn in three sizes: `wide` (the floor map taking the place of the menu), `docked` (a narrow column
 * beside the menu) and `stack` (a full-width step on phones).
 */
import { ArrowLeft, BellRing, LayoutList, Map as MapIcon, PanelLeftClose, PencilLine, Plus } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useNow } from '@/core/lib/hooks';
import type { Msg } from '@/core/types';
import { Button, cn, EmptyState, IconButton, SegmentedControl } from '@/core/ui';
import { TABLE_STATUS_LABELS, type Order, type OrderMode, type TableState, type TableStatus } from '@/sectors/restaurant/data';
import { m } from '../messages';
import type { FloorView } from '../prefs';
import { MarkDot, MODE_ICON, TABLE_LOOK, TOUCH_EMPTY } from './bits';
import { FloorMap } from './FloorMap';
import { OrderCard } from './OrderCard';
import { TableList } from './TableList';

export type ContextLayout = 'wide' | 'docked' | 'stack';

type QueueMode = Exclude<OrderMode, 'dine_in'>;

const QUEUE_TEXT: Record<QueueMode, { title: Msg; create: Msg; empty: Msg; emptyHint: Msg }> = {
  takeaway: { title: m.takeawayQueue, create: m.newTakeaway, empty: m.queueEmptyTakeaway, emptyHint: m.queueEmptyHintTakeaway },
  drive_up: { title: m.driveUpQueue, create: m.newDriveUp, empty: m.queueEmptyDriveUp, emptyHint: m.queueEmptyHintDriveUp },
  delivery: { title: m.deliveryQueue, create: m.newDelivery, empty: m.queueEmptyDelivery, emptyHint: m.queueEmptyHintDelivery },
};

/** "New … order" wording of an order type that needs no table. */
export const newOrderLabel = (mode: QueueMode): Msg => QUEUE_TEXT[mode].create;

export interface OrderContextProps {
  mode: OrderMode;
  layout: ContextLayout;
  /** The order in the cart. */
  order: Order | null;
  tables: readonly TableState[];
  /** Open orders of the current order type (takeaway, drive-up, delivery), oldest first. */
  queue: readonly Order[];
  branchName: string;
  floorView: FloorView;
  onFloorView: (view: FloorView) => void;
  onPickTable: (state: TableState) => void;
  onRecall: (orderId: string) => void;
  onNewOrder: () => void;
  /** Docked dine-in panel: open the floor map over the menu. */
  onOpenMap?: () => void;
  /** Wide floor with an order in the cart: return to the menu. */
  onCloseMap?: () => void;
  /** Docked panel: tuck it away. */
  onCollapse?: () => void;
  className?: string;
}

export function OrderContext(props: OrderContextProps) {
  const { tr } = useI18n();
  // One ticking clock for every timer of the region.
  const now = useNow(1000);
  return (
    <section aria-label={tr(m.contextRegion)} className={cn('flex min-h-0 min-w-0 flex-col', props.className)}>
      {props.mode === 'dine_in' ? <FloorPanel {...props} now={now} /> : <QueuePanel {...props} mode={props.mode} now={now} />}
    </section>
  );
}

/* ---------------------------------- floor --------------------------------- */

function FloorPanel({ layout, order, tables, branchName, floorView, onFloorView, onPickTable, onOpenMap, onCloseMap, onCollapse, now }: OrderContextProps & { now: number }) {
  const { tr } = useI18n();
  const activeTableId = order?.mode === 'dine_in' ? (order.tableId ?? null) : null;

  if (tables.length === 0) {
    return (
      <>
        <PanelHeader title={tr(m.floorTitle)} layout={layout} onCollapse={onCollapse} />
        <EmptyState icon={MapIcon} title={tr(m.noTables)} description={tr(m.noTablesHint)} className={TOUCH_EMPTY} />
      </>
    );
  }

  if (layout === 'docked') {
    return (
      <>
        <PanelHeader title={tr(m.floorTitle)} layout={layout} onCollapse={onCollapse} />
        <div className="px-2.5 pb-2.5">
          <Button size="touch" block icon={MapIcon} onClick={onOpenMap} className="px-3" data-testid="pos-open-map">
            {tr(m.openFloorMap)}
          </Button>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-3">
          <TableList tables={tables} activeTableId={activeTableId} now={now} dense onPick={onPickTable} />
        </div>
      </>
    );
  }

  const viewToggle = (
    <SegmentedControl<FloorView>
      size="touch"
      label={tr(m.floorView)}
      value={floorView}
      onChange={onFloorView}
      options={[
        { value: 'map', label: tr(m.viewMap), icon: MapIcon, testId: 'pos-floor-map' },
        { value: 'list', label: tr(m.viewList), icon: LayoutList, testId: 'pos-floor-list' },
      ]}
    />
  );

  return (
    <>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pt-3 pb-2">
        <div className="min-w-0 flex-1 basis-24 sm:basis-56">
          <h2 className="text-lg font-semibold text-ink">{tr(m.floorTitle)}</h2>
          <p className="text-[15px] text-ink-2 max-sm:hidden">{tr(m.floorHint)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {viewToggle}
          {onCloseMap ? (
            <Button size="touch" icon={ArrowLeft} flipIcon onClick={onCloseMap} className="px-4" data-testid="pos-close-map">
              {tr(m.backToMenu)}
            </Button>
          ) : null}
        </div>
      </header>
      <div className={cn('min-h-0 flex-1 px-3', floorView === 'list' && 'scrollbar-thin overflow-y-auto overscroll-contain pb-3')}>
        {floorView === 'map' ? (
          <FloorMap tables={tables} activeTableId={activeTableId} now={now} label={tr(m.floorMapOf, { branch: branchName })} onPick={onPickTable} />
        ) : (
          <TableList tables={tables} activeTableId={activeTableId} now={now} onPick={onPickTable} />
        )}
      </div>
      <FloorLegend tables={tables} map={floorView === 'map'} />
    </>
  );
}

const LEGEND_ORDER: readonly TableStatus[] = ['free', 'occupied', 'bill_printed'];

/** What the colours and icons of the floor mean, with how many tables are in each state. */
function FloorLegend({ tables, map }: { tables: readonly TableState[]; map: boolean }) {
  const { tr } = useI18n();
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5 text-[15px] text-ink-2">
      {LEGEND_ORDER.map((status) => {
        const look = TABLE_LOOK[status];
        const Icon = look.icon;
        return (
          <li key={status} className="flex items-center gap-1.5">
            <span className={cn('grid size-7 shrink-0 place-items-center rounded-md border-2', look.tile)}>
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <span>{tr(TABLE_STATUS_LABELS[status])}</span>
            <span className="num font-semibold text-ink">{tables.filter((state) => state.status === status).length}</span>
          </li>
        );
      })}
      {map && tables.some((state) => state.unsentCount > 0) ? (
        <li className="flex items-center gap-1.5">
          <MarkDot icon={PencilLine} tone="accent" />
          <span>{tr(m.legendUnsent)}</span>
        </li>
      ) : null}
      {map && tables.some((state) => state.readyCount > 0) ? (
        <li className="flex items-center gap-1.5">
          <MarkDot icon={BellRing} tone="good" />
          <span>{tr(m.legendReady)}</span>
        </li>
      ) : null}
    </ul>
  );
}

/* ---------------------------------- queue --------------------------------- */

function QueuePanel({ mode, layout, order, queue, onRecall, onNewOrder, onCollapse, now }: OrderContextProps & { mode: QueueMode; now: number }) {
  const { tr } = useI18n();
  const text = QUEUE_TEXT[mode];
  const dense = layout === 'docked';
  return (
    <>
      <PanelHeader title={tr(text.title)} count={queue.length} layout={layout} onCollapse={onCollapse} />
      <div className={cn(dense ? 'px-2.5 pb-2.5' : 'px-3 pb-3')}>
        <Button size="touch" variant="outline" block icon={Plus} onClick={onNewOrder} className="px-3" data-testid="pos-new-order">
          {tr(text.create)}
        </Button>
      </div>
      <div className={cn('scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain', dense ? 'px-2.5 pb-3' : 'px-3 pb-3')}>
        {queue.length === 0 ? (
          <EmptyState icon={MODE_ICON[mode]} title={tr(text.empty)} description={tr(text.emptyHint)} className={cn('py-6', TOUCH_EMPTY)} />
        ) : (
          <ul className={cn('grid gap-2', !dense && 'sm:grid-cols-2')}>
            {queue.map((item) => (
              <li key={item.id} className="min-w-0">
                <OrderCard order={item} now={now} active={item.id === order?.id} onSelect={() => onRecall(item.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/* --------------------------------- header --------------------------------- */

function PanelHeader({ title, count, layout, onCollapse }: { title: string; count?: number; layout: ContextLayout; onCollapse?: () => void }) {
  const { tr } = useI18n();
  return (
    <header className={cn('flex items-center gap-2', layout === 'docked' ? 'px-2.5 pt-2 pb-1.5' : 'px-3 pt-3 pb-2')}>
      <h2 className={cn('min-w-0 flex-1 truncate font-semibold text-ink', layout === 'docked' ? 'text-base' : 'text-lg')}>
        {title}
        {count !== undefined && count > 0 ? <span className="num ms-2 rounded-full bg-sunken px-2 py-0.5 text-[15px] font-semibold text-ink-2">{count}</span> : null}
      </h2>
      {layout === 'docked' && onCollapse ? (
        <IconButton icon={PanelLeftClose} flipIcon label={tr(m.hidePanel)} size="lg" onClick={onCollapse} className="size-12" data-testid="pos-context-collapse" />
      ) : null}
    </header>
  );
}
