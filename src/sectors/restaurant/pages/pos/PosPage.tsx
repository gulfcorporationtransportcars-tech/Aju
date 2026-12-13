/**
 * Point of sale — the ordering surface (fullscreen route `pos`).
 *
 * Three regions: the order context (order type, floor map or order queue), the menu, and the cart. From 1024px
 * they sit side by side — the floor map takes the place of the menu while a table is being chosen — and below
 * that they become three steps with a sticky cart bar.
 *
 * This page owns only what is on screen: the order type, which order is in the cart and which dialog is open.
 * Orders live in the restaurant store; every change goes through its actions.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Map as MapIcon, PanelLeftOpen } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useDocumentTitle, useMediaQuery } from '@/core/lib/hooks';
import { subscribeWriteConflicts } from '@/core/lib/persist';
import { useQueryParams } from '@/core/lib/query';
import { useVat } from '@/core/settings';
import { cn, ConfirmDialog, IconButton, Money, Tabs, useToast } from '@/core/ui';
import {
  addLine,
  errorMessage,
  findOrderByNumberOrReceipt,
  getRestaurant,
  openOrder,
  openOrders,
  orderNeedsVoidApproval,
  orderTotals,
  sendToKitchen,
  STATION_LABELS,
  STATIONS,
  tableStates,
  updateLine,
  useRestaurant,
  useRestaurantQuery,
  voidOrder,
  type AddLineInput,
  type DiningTable,
  type MenuItem,
  type Order,
  type OrderLine,
  type OrderMode,
  type RestaurantError,
  type TableState,
} from '@/sectors/restaurant/data';
import { PAID_TOAST_ID } from './checkout/parts';
import { MODE_ICON } from './components/bits';
import { Cart } from './components/Cart';
import { GuestsModal } from './components/GuestsModal';
import { ItemSheet, type ItemSheetChoice } from './components/ItemSheet';
import { MENU_SEARCH_ID, MenuPanel } from './components/MenuPanel';
import { OpenOrdersDrawer } from './components/OpenOrdersDrawer';
import { orderIdentity } from './components/OrderCard';
import { OrderContext } from './components/OrderContext';
import { OrderDetailsModal } from './components/OrderDetailsModal';
import { PosDialogs, usePosDialogs, type CheckoutKind } from './components/PosDialogs';
import { ModeSwitch, OpenOrdersButton, ShiftChip } from './components/Toolbar';
import { countLabel, isAbandonedOrder, ITEM_FORMS, itemHasOptions, joinList, lineCounts, stationUnits } from './lib';
import { m } from './messages';
import { readPosSession, usePosPrefs, writePosSession, type FloorView } from './prefs';

type Step = 'order' | 'menu' | 'cart';

interface SheetState {
  itemId: string;
  /** Draft line being edited; `null` adds a new line. */
  lineId: string | null;
  /** Order the sheet was opened for. */
  orderId: string | null;
  /** Counts the openings so each one starts from a clean form. */
  opening: number;
  /**
   * The sheet was put away without adding (a tap outside it — on the top bar's language or theme switch, say):
   * opening the same item for the same order again brings back the size, options, quantity and note chosen.
   */
  kept: boolean;
}

interface DetailsState {
  mode: OrderMode;
  /** Order being edited; `null` starts a new one. */
  orderId: string | null;
  opening: number;
}

export default function PosPage() {
  const i18n = useI18n();
  const { tr, lang } = i18n;
  useDocumentTitle(tr(m.pageTitle));
  const toast = useToast();
  // A payment that another window's change in the same instant took back must not stay announced as complete
  // (the shell says it was not saved, and the checkout shows the bill still to pay).
  useEffect(() => subscribeWriteConflicts((stores) => stores.includes('restaurant') && toast.dismiss(PAID_TOAST_ID)), [toast]);
  const vat = useVat();
  const wide = useMediaQuery('(min-width: 1024px)');
  /** A large touch monitor: the floor map, the menu and the cart all fit side by side. */
  const roomy = useMediaQuery('(min-width: 1800px)');
  const phone = !useMediaQuery('(min-width: 640px)');

  const orders = useRestaurant((s) => s.orders);
  const branches = useRestaurant((s) => s.branches);
  const activeBranchId = useRestaurant((s) => s.activeBranchId);
  const modifierGroups = useRestaurant((s) => s.modifierGroups);
  const tables = useRestaurantQuery((data) => tableStates(data, undefined, vat), [vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);
  const open = useRestaurantQuery((data) => openOrders(data));
  const branch = branches.find((b) => b.id === activeBranchId);

  const collapsed = usePosPrefs((s) => s.contextCollapsed);
  const setCollapsed = usePosPrefs((s) => s.setContextCollapsed);
  const savedFloorView = usePosPrefs((s) => s.floorView);
  const setFloorView = usePosPrefs((s) => s.setFloorView);
  const floorView: FloorView = savedFloorView ?? (phone ? 'list' : 'map');

  /* ------------------------------ screen state ----------------------------- */

  const [restored] = useState(readPosSession);
  const [mode, setMode] = useState<OrderMode>(restored?.mode ?? 'dine_in');
  const [activeOrderId, setActiveOrderId] = useState<string | null>(restored?.orderId ?? null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('order');
  const [mapOpen, setMapOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [details, setDetails] = useState<DetailsState | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [guestsTable, setGuestsTable] = useState<DiningTable | null>(null);
  const [guestsOpen, setGuestsOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  /** Item tapped before a drive-up or delivery order existed: added once the order has been started. */
  const pendingItemId = useRef<string | null>(null);
  const dialogs = usePosDialogs();

  const order = useMemo(
    () => (activeOrderId ? (orders.find((o) => o.id === activeOrderId && o.status === 'open' && o.branchId === activeBranchId) ?? null) : null),
    [orders, activeOrderId, activeBranchId],
  );
  const queue = useMemo(() => open.filter((o) => o.mode === mode), [open, mode]);
  const tableOf = useCallback((tableId: string | undefined) => (tableId ? tables.find((state) => state.table.id === tableId) : undefined), [tables]);
  const tableLabelOf = useCallback((tableId: string | undefined) => tableOf(tableId)?.table.label, [tableOf]);
  const orderTable = order ? tableOf(order.tableId) : undefined;

  useEffect(() => writePosSession({ mode, orderId: activeOrderId }), [mode, activeOrderId]);

  // The cart follows the store: an order paid, voided or merged (here or on another screen) leaves it.
  const dialogOpen = dialogs.open;
  useEffect(() => {
    if (!activeOrderId) return;
    const current = orders.find((o) => o.id === activeOrderId);
    if (current && current.status === 'open' && current.branchId === activeBranchId) {
      if (current.mode !== mode) setMode(current.mode);
      return;
    }
    const merged = current?.mergedInto ? orders.find((o) => o.id === current.mergedInto && o.status === 'open') : undefined;
    if (merged) {
      setActiveOrderId(merged.id);
      setMode(merged.mode);
      return;
    }
    setActiveOrderId(null);
    setSelectedLineId(null);
    setSheetOpen(false);
    setDetailsOpen(false);
    setDiscardOpen(false);
    // A dialog of this window closed the order itself (payment, void): it says so. Otherwise another screen did.
    if (current && !dialogOpen) toast.info(tr(m.orderClosedElsewhere, { ticket: `#${current.ticketNo}` }), { id: 'pos-order-closed' });
    // Only the store and the order on screen decide this; the rest is read as it is at that moment.
  }, [orders, activeOrderId, activeBranchId]);

  // A line that left the draft state (sent from this screen or paid) has no controls to show any more.
  useEffect(() => {
    if (selectedLineId && !order?.lines.some((line) => line.id === selectedLineId && line.status === 'draft')) setSelectedLineId(null);
  }, [order, selectedLineId]);

  /* -------------------------------- actions -------------------------------- */

  const fail = useCallback((code: RestaurantError) => toast.error(tr(errorMessage(code))), [toast, tr]);

  /** Take the order off the screen. It stays open — unless it is an empty order without a table, which is dropped. */
  const release = (announce: boolean) => {
    if (!order) return;
    if (isAbandonedOrder(order)) {
      const dropped = voidOrder(order.id, { reason: '' });
      if (dropped.ok && announce) toast.info(tr(m.emptyDiscarded));
    } else {
      const unsent = lineCounts(order).draft;
      const title = tr(m.heldTitle, { ticket: `#${order.ticketNo}` });
      if (unsent > 0) toast.warn(title, { id: 'pos-hold', description: tr(m.heldUnsent, { count: countLabel(unsent, ITEM_FORMS, lang) }) });
      else if (announce) toast.info(title, { id: 'pos-hold' });
    }
    setActiveOrderId(null);
    setSelectedLineId(null);
  };

  const hold = () => {
    release(true);
    setMapOpen(false);
    setStep('order');
  };

  const changeMode = (next: OrderMode) => {
    if (next === mode) return;
    release(false);
    setMode(next);
    setMapOpen(false);
  };

  const show = (target: Order) => {
    if (order && order.id !== target.id) release(false);
    setActiveOrderId(target.id);
    setMode(target.mode);
    setSelectedLineId(null);
    setMapOpen(false);
    setDrawerOpen(false);
    setStep(target.lines.length > 0 ? 'cart' : 'menu');
  };

  const recall = (orderId: string) => {
    const target = open.find((o) => o.id === orderId);
    if (target) show(target);
  };

  // `pos?order=<number>` (from the orders register) brings that open order to the till.
  const [params, patchParams] = useQueryParams();
  const linked = params.get('order');
  useEffect(() => {
    if (!linked) return;
    const data = getRestaurant();
    const target = findOrderByNumberOrReceipt(data, linked);
    if (target && target.status === 'open' && target.branchId === data.activeBranchId) show(target);
    else toast.warn(tr(m.linkedNotOpen, { number: ltr(linked) }), { id: 'pos-linked-order' });
    patchParams({ order: '' });
    // Only a new link in the address bar decides this.
  }, [linked]);

  /**
   * Once the dialog that started an order has closed, its trigger (the table on the map, the "new order" button)
   * may have left the screen with it, dropping the keyboard focus on the page itself: take it to the menu search,
   * so a keyboard user carries on with the order instead of tabbing from the top of the page.
   */
  const focusMenuAfterDialog = () => {
    let tries = 0;
    const attempt = () => {
      const active = document.activeElement;
      const lost = !active || active === document.body || !active.isConnected;
      const inDialog = !!active?.closest('[role="dialog"]');
      if (lost) {
        document.getElementById(MENU_SEARCH_ID)?.focus();
        return;
      }
      if (inDialog && tries++ < 20) window.setTimeout(attempt, 50);
    };
    window.setTimeout(attempt, 50);
  };

  const pickTable = (state: TableState) => {
    if (state.orderId) {
      recall(state.orderId);
      return;
    }
    toast.dismiss();
    setGuestsTable(state.table);
    setGuestsOpen(true);
  };

  const seatGuests = (table: DiningTable, guests: number) => {
    const opened = openOrder({ mode: 'dine_in', tableId: table.id, guests });
    if (!opened.ok) {
      fail(opened.error);
      return;
    }
    setGuestsOpen(false);
    show(opened.value);
    focusMenuAfterDialog();
  };

  const startOrder = () => {
    if (mode === 'dine_in') {
      if (wide) setMapOpen(true);
      else setStep('order');
      return;
    }
    toast.dismiss();
    setDetails((current) => ({ mode, orderId: null, opening: (current?.opening ?? 0) + 1 }));
    setDetailsOpen(true);
  };

  const editDetails = () => {
    if (!order) return;
    toast.dismiss();
    setDetails((current) => ({ mode: order.mode, orderId: order.id, opening: (current?.opening ?? 0) + 1 }));
    setDetailsOpen(true);
  };

  const openSheet = (itemId: string, lineId: string | null) => {
    // Toasts sit over the corner where a dialog keeps its buttons: clear them before one opens.
    toast.dismiss();
    const orderId = order?.id ?? null;
    setSheet((current) =>
      current?.kept && current.itemId === itemId && current.lineId === lineId && current.orderId === orderId
        ? { ...current, kept: false }
        : { itemId, lineId, orderId, opening: (current?.opening ?? 0) + 1, kept: false },
    );
    setSheetOpen(true);
  };

  /** Add a line to the order on screen (or to `orderId`); a takeaway order is opened on the first item. */
  const addToOrder = (input: AddLineInput, orderId: string | undefined = order?.id): RestaurantError | null => {
    let target = orderId;
    if (!target) {
      const opened = openOrder({ mode: 'takeaway' });
      if (!opened.ok) return opened.error;
      target = opened.value.id;
      setActiveOrderId(target);
      setMode('takeaway');
    }
    const added = addLine(target, input);
    if (!added.ok) return added.error;
    setSelectedLineId(added.value.id);
    return null;
  };

  /** A menu tile was tapped: open the item sheet when there is something to choose, otherwise add it. */
  const pickItem = (item: MenuItem, orderId: string | undefined = order?.id) => {
    if (!orderId && mode === 'dine_in') {
      toast.info(tr(m.chooseTableFirst), { id: 'pos-choose-table' });
      if (wide) setMapOpen(true);
      else setStep('order');
      return;
    }
    if (!orderId && mode !== 'takeaway') {
      pendingItemId.current = item.id;
      startOrder();
      return;
    }
    if (itemHasOptions(item, modifierGroups)) {
      openSheet(item.id, null);
      return;
    }
    const refusal = addToOrder({ itemId: item.id }, orderId);
    if (refusal) fail(refusal);
  };

  const detailsDone = (saved: Order, created: boolean) => {
    setDetailsOpen(false);
    if (!created) {
      toast.success(tr(m.detailsSaved));
      return;
    }
    const pending = pendingItemId.current;
    pendingItemId.current = null;
    show(saved);
    setStep('menu');
    focusMenuAfterDialog();
    const item = pending ? useRestaurant.getState().items.find((i) => i.id === pending) : undefined;
    if (item) pickItem(item, saved.id);
  };

  const submitSheet = (choice: ItemSheetChoice): RestaurantError | null => {
    if (!sheet) return null;
    if (sheet.lineId) {
      if (!order) return 'order_not_found';
      const updated = updateLine(order.id, sheet.lineId, { qty: choice.qty, note: choice.note, modifierOptionIds: choice.modifierOptionIds, ...(choice.sizeId ? { sizeId: choice.sizeId } : {}) });
      if (!updated.ok) return updated.error;
      setSelectedLineId(updated.value.id);
    } else {
      const refusal = addToOrder(choice);
      if (refusal) return refusal;
    }
    setSheet((current) => (current ? { ...current, kept: false } : current));
    setSheetOpen(false);
    return null;
  };

  const send = () => {
    if (!order) return;
    const sent = sendToKitchen(order.id);
    if (!sent.ok) {
      fail(sent.error);
      return;
    }
    const units = stationUnits(sent.value.order.lines, sent.value.lineIds);
    const parts = STATIONS.filter((station) => units[station] > 0).map((station) =>
      tr(m.sentTo, { count: countLabel(units[station], ITEM_FORMS, lang), station: tr(STATION_LABELS[station]) }),
    );
    toast.success(tr(m.sentTitle), { description: joinList(parts, lang) });
    setSelectedLineId(null);
  };

  const cancelOrder = () => {
    if (!order) return;
    // Something already went to the kitchen: cancelling needs a reason and a manager (checkout dialog).
    toast.dismiss();
    if (orderNeedsVoidApproval(order)) dialogs.openDialog('voidOrder', order.id);
    else setDiscardOpen(true);
  };

  const discard = () => {
    setDiscardOpen(false);
    if (!order) return;
    const dropped = voidOrder(order.id, { reason: '' });
    if (!dropped.ok) {
      fail(dropped.error);
      return;
    }
    toast.success(tr(m.orderDiscarded));
    setActiveOrderId(null);
    setSelectedLineId(null);
    setStep('order');
  };

  const openCheckout = (kind: CheckoutKind, lineId?: string) => {
    if (!order) return;
    toast.dismiss();
    dialogs.openDialog(kind, order.id, lineId);
  };

  /* --------------------------------- regions -------------------------------- */

  const sheetLine: OrderLine | null = sheet?.lineId ? (order?.lines.find((line) => line.id === sheet.lineId) ?? null) : null;
  const detailsOrder = details?.orderId ? (orders.find((o) => o.id === details.orderId) ?? null) : null;
  // On a tablet the floor map takes the place of the menu while a table is being chosen.
  const mapOverMenu = !roomy && mode === 'dine_in' && (!order || mapOpen);

  const context = (layout: 'wide' | 'docked' | 'stack', className: string) => (
    <OrderContext
      mode={mode}
      layout={layout}
      order={order}
      tables={tables}
      queue={queue}
      branchName={branch ? i18n.L(branch) : ''}
      floorView={floorView}
      onFloorView={setFloorView}
      onPickTable={pickTable}
      onRecall={recall}
      onNewOrder={startOrder}
      {...(layout === 'docked' ? { onOpenMap: () => setMapOpen(true), onCollapse: () => setCollapsed(true) } : {})}
      {...(layout === 'wide' && mapOverMenu && order ? { onCloseMap: () => setMapOpen(false) } : {})}
      className={className}
    />
  );

  const cart = (className: string) => (
    <Cart
      order={order}
      mode={mode}
      table={orderTable}
      selectedLineId={selectedLineId}
      onSelectLine={setSelectedLineId}
      onEditLine={(line) => openSheet(line.itemId, line.id)}
      onEditDetails={editDetails}
      onCancelOrder={cancelOrder}
      onHold={hold}
      onSend={send}
      onDialog={openCheckout}
      onSwitchBill={recall}
      {...(mode !== 'dine_in' || !wide ? { onStart: startOrder } : {})}
      className={className}
    />
  );

  const overlays = (
    <>
      <OpenOrdersDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} orders={open} activeOrderId={order?.id ?? null} tableLabelOf={tableLabelOf} onRecall={recall} />
      <GuestsModal table={guestsTable} open={guestsOpen} onClose={() => setGuestsOpen(false)} onConfirm={seatGuests} />
      {details ? (
        <OrderDetailsModal
          key={`details-${details.opening}`}
          open={detailsOpen}
          onClose={() => {
            pendingItemId.current = null;
            setDetailsOpen(false);
          }}
          mode={details.mode}
          order={detailsOrder}
          onDone={detailsDone}
        />
      ) : null}
      {sheet ? (
        <ItemSheet
          key={`sheet-${sheet.opening}`}
          open={sheetOpen}
          onClose={() => {
            setSheetOpen(false);
            setSheet((current) => (current ? { ...current, kept: true } : current));
          }}
          itemId={sheet.itemId}
          line={sheetLine}
          onSubmit={submitSheet}
        />
      ) : null}
      <ConfirmDialog
        open={discardOpen}
        tone="danger"
        title={tr(m.discardTitle)}
        message={order?.mode === 'dine_in' && orderTable ? tr(m.discardMessageTable, { label: orderTable.table.label }) : tr(m.discardMessage)}
        confirmLabel={tr(m.discardConfirm)}
        cancelLabel={tr(m.keepOrder)}
        onConfirm={discard}
        onCancel={() => setDiscardOpen(false)}
      />
      <PosDialogs dialog={dialogs.dialog} open={dialogs.open} closeDialog={dialogs.closeDialog} onShowOrder={recall} />
    </>
  );

  // The dialogs (checkout with its keyed tenders, payment complete with its receipt, the item sheet …) are
  // rendered at the same place whatever the layout, so turning a tablet or laying the page out at 80mm to print
  // the receipt never unmounts them: only the layout beside them changes.
  return (
    <>
      {wide ? wideLayout() : stackLayout()}
      {overlays}
    </>
  );

  function wideLayout() {
    return (
      <div className="flex h-full min-h-0 flex-col" data-testid="pos" data-layout="wide">
        <h1 className="sr-only">{tr(m.pageTitle)}</h1>
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
          <ModeSwitch mode={mode} onChange={changeMode} className="min-w-0" />
          <span className="min-w-0 flex-1" />
          <ShiftChip className="max-w-[18rem] shrink" />
          <OpenOrdersButton count={open.length} onClick={() => setDrawerOpen(true)} />
        </div>
        <div className="flex min-h-0 flex-1">
          {mapOverMenu ? (
            context('wide', 'flex-1')
          ) : (
            <>
              {roomy ? (
                context('wide', 'w-[38rem] shrink-0 border-e border-line')
              ) : collapsed ? (
                <ContextRail mode={mode} count={mode === 'dine_in' ? tables.filter((state) => state.status !== 'free').length : queue.length} onExpand={() => setCollapsed(false)} onOpenMap={() => setMapOpen(true)} />
              ) : (
                context('docked', 'w-60 shrink-0 border-e border-line bg-surface xl:w-72')
              )}
              <MenuPanel order={order} onPick={pickItem} className="flex-1" />
            </>
          )}
          {cart('w-[21rem] shrink-0 border-s border-line xl:w-[23rem] 2xl:w-[26rem]')}
        </div>
      </div>
    );
  }

  function stackLayout() {
    const units = order ? lineCounts(order) : null;
    return (
      <div className="flex h-full min-h-0 flex-col" data-testid="pos" data-layout="stack">
        <h1 className="sr-only">{tr(m.pageTitle)}</h1>
        <Tabs<Step>
          variant="underline"
          size="touch"
          label={tr(m.steps)}
          value={step}
          onChange={setStep}
          tabs={[
            { id: 'order', label: tr(m.stepOrder), testId: 'pos-step-order' },
            { id: 'menu', label: tr(m.stepMenu), testId: 'pos-step-menu' },
            { id: 'cart', label: tr(m.stepCart), badge: units && units.units > 0 ? units.units : undefined, testId: 'pos-step-cart' },
          ]}
          className="shrink-0 bg-surface px-2"
        />
        {step === 'order' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-col gap-2 px-3 pt-2.5">
              <ModeSwitch mode={mode} onChange={changeMode} icons={!phone} />
              <div className="flex items-stretch gap-2">
                <ShiftChip className="flex-1" />
                <OpenOrdersButton count={open.length} onClick={() => setDrawerOpen(true)} compact={phone} />
              </div>
            </div>
            {context('stack', 'flex-1')}
          </div>
        ) : step === 'menu' ? (
          <MenuPanel order={order} onPick={pickItem} className="flex-1" />
        ) : (
          cart('flex-1')
        )}
        {order && units && step !== 'cart' ? <CartBar order={order} tableLabel={orderTable?.table.label} units={units.units} unsent={units.draft} onOpen={() => setStep('cart')} /> : null}
      </div>
    );
  }
}

/* ---------------------------- collapsed context ---------------------------- */

/** The tables / open orders panel tucked away: a narrow rail that brings it back. */
function ContextRail({ mode, count, onExpand, onOpenMap }: { mode: OrderMode; count: number; onExpand: () => void; onOpenMap: () => void }) {
  const { tr } = useI18n();
  const ModeIcon = MODE_ICON[mode];
  return (
    <div className="flex w-16 shrink-0 flex-col items-center gap-2 border-e border-line bg-surface py-2">
      <IconButton
        icon={PanelLeftOpen}
        flipIcon
        size="lg"
        variant="secondary"
        label={tr(mode === 'dine_in' ? m.showTables : m.showQueue)}
        onClick={onExpand}
        className="size-12"
        data-testid="pos-context-expand"
      />
      {mode === 'dine_in' ? <IconButton icon={MapIcon} size="lg" variant="secondary" label={tr(m.openFloorMap)} onClick={onOpenMap} className="size-12" data-testid="pos-open-map" /> : null}
      <span className="mt-1 flex flex-col items-center gap-1 text-ink-2" aria-hidden="true">
        <ModeIcon className="size-5" />
        <span className="num rounded-full bg-sunken px-2 py-0.5 text-[15px] font-semibold">{count}</span>
      </span>
    </div>
  );
}

/* ----------------------------- sticky cart bar ----------------------------- */

/** On phones: the order in the cart at a glance, pinned under the Order and Menu steps. */
function CartBar({ order, tableLabel, units, unsent, onOpen }: { order: Order; tableLabel: string | undefined; units: number; unsent: number; onOpen: () => void }) {
  const i18n = useI18n();
  const { tr, lang } = i18n;
  const vat = useVat();
  const totals = useMemo(() => orderTotals(order, vat), [order, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);
  const identity = orderIdentity(order, tableLabel, i18n);
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="pos-cart-bar"
      className="flex min-h-16 shrink-0 items-center gap-3 border-t border-line-strong bg-surface px-3 py-2 text-start active:bg-sunken"
    >
      <span className="num grid size-11 shrink-0 place-items-center rounded-lg bg-accent text-lg font-bold text-accent-fg">{units}</span>
      <span className="min-w-0 flex-1 leading-snug">
        <span className="flex items-baseline gap-2">
          <span className={cn('min-w-0 truncate text-base font-semibold text-ink', identity.primaryLtr && 'num')}>{identity.primary}</span>
          <span className="num shrink-0 text-[15px] font-semibold text-ink-2">#{order.ticketNo}</span>
        </span>
        <span className={cn('block truncate text-[15px]', unsent > 0 ? 'font-medium text-accent-ink' : 'text-ink-2')}>
          {unsent > 0 ? tr(m.heldUnsent, { count: countLabel(unsent, ITEM_FORMS, lang) }) : countLabel(units, ITEM_FORMS, lang)}
        </span>
      </span>
      <Money value={totals.total} strong className="shrink-0 text-lg text-ink" />
      <ChevronRight className="rtl-flip size-5 shrink-0 text-ink-3" aria-hidden="true" />
    </button>
  );
}
