/**
 * Kitchen & barista display: the live board of tickets fired from the point
 * of sale, one station at a time or all of them at the pass.
 *
 * The store syncs between windows of the same device, so a ticket sent from
 * the POS in another window shows up here without a reload, and a bump here
 * changes the line's status there.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { BellRing, CircleCheckBig, ListChecks, PartyPopper, TriangleAlert, Undo2 } from 'lucide-react';
import { useCurrentUser, useHasRole } from '@/core/auth';
import { formatElapsed, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle, useMediaQuery, useNow } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import type { Result } from '@/core/types';
import { Alert, Button, cn, EmptyState, LanguageToggle, LinkButton, SegmentedControl, Tabs, ThemeToggle, useToast, type TabItem } from '@/core/ui';
import {
  bumpTicket,
  errorMessage,
  getRestaurant,
  kdsCounts,
  recallTicket,
  RESTAURANT_ROLES,
  serveTicket,
  setLineStatus,
  startLines,
  STATION_LABELS,
  useRestaurant,
  useRestaurantQuery,
  type KdsStationCounts,
  type KdsTicket,
  type OrderLine,
  type RestaurantError,
  type Station,
} from '@/sectors/restaurant/data';
import {
  allDayTotals,
  averagePrep,
  boardTickets,
  createChimeMemory,
  defaultStationView,
  detectChimes,
  orderIdOfLine,
  parseStationView,
  splitLanes,
  STATION_VIEWS,
  viewCounts,
  type PrepAverage,
  type StationView,
} from './board';
import { AllDayPanel } from './components/AllDayPanel';
import { SoldOutControl } from './components/SoldOutControl';
import { SoundControl } from './components/SoundControl';
import { StateCounters } from './components/StateCounters';
import { TicketCard } from './components/TicketCard';
import { m, STATION_SHORT_LABELS } from './messages';
import { useKdsPrefs } from './prefs';
import { chimeLength, playChime, unlockAudio, useAudioStatus } from './sound';
import { STATION_ICONS } from './visuals';

type Pane = 'active' | 'ready' | 'allDay';

/** How long the "handed over — undo" bar stays after a ticket was served. */
const UNDO_SERVE_MS = 12_000;

/** Taps closer together than this, around a tap that moved a card, count as one. */
const DOUBLE_TAP_MS = 400;

interface ServedTicket {
  key: string;
  ticketNo: number;
  /** The lines that were handed over, each with the bill that holds it. */
  lines: { orderId: string; lineId: string }[];
  at: number;
}

export default function KdsPage() {
  const { tr } = useI18n();
  const toast = useToast();
  const { path } = useWorkspace();
  const user = useCurrentUser();
  const [params, patchParams] = useQueryParams();
  const view = parseStationView(params.get('station')) ?? defaultStationView(user?.role);
  const now = useNow();
  const today = toOmanDate(now);

  const branchId = useRestaurant((s) => s.activeBranchId);
  const tickets = useRestaurantQuery((data) => boardTickets(data, view, now), [view, now]);
  const counts = useRestaurantQuery((data) => kdsCounts(data, now), [now]);
  const average = useRestaurantQuery((data) => averagePrep(data, view, today), [view, today]);

  const canKitchen = useHasRole(RESTAURANT_ROLES.kitchenKds);
  const canBarista = useHasRole(RESTAURANT_ROLES.baristaKds);
  const canServe = useHasRole(RESTAURANT_ROLES.serve);
  const canOrder = useHasRole(RESTAURANT_ROLES.orders);
  const canWork = (station: Station) => (station === 'kitchen' ? canKitchen : canBarista);

  /** Cancellation notices the cook has acknowledged on this screen. */
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [served, setServed] = useState<ServedTicket | null>(null);
  const lanes = useMemo(() => splitLanes(tickets, dismissed), [tickets, dismissed]);
  const allDay = useMemo(() => allDayTotals(tickets), [tickets]);
  const shown = viewCounts(counts, view);

  const stationTitle = view === 'all' ? tr(m.allStations) : tr(STATION_LABELS[view]);
  useDocumentTitle(view === 'all' ? tr(m.pageTitle) : stationTitle);

  /* ------------------------------- chimes -------------------------------- */

  const soundOn = useKdsPrefs((s) => s.soundOn);
  const audio = useAudioStatus();
  const memory = useRef(createChimeMemory());
  useEffect(() => {
    // The board of another branch or station is a different board: its tickets are not announced as arrivals.
    const events = detectChimes(memory.current, tickets, `${branchId}:${view}`);
    if (!soundOn) return;
    if (events.arrived.length > 0) {
      playChime('new');
      if (events.delayed.length > 0) playChime('delayed', chimeLength('new') + 0.35);
    } else if (events.delayed.length > 0) {
      playChime('delayed');
    }
  }, [tickets, view, branchId, soundOn]);

  // Sound was left on, but after a reload the browser stays silent until the page is touched: any tap starts it.
  const soundWaiting = soundOn && audio === 'idle';
  useEffect(() => {
    if (!soundWaiting) return;
    const start = () => void unlockAudio();
    window.addEventListener('click', start, true);
    window.addEventListener('keydown', start, true);
    return () => {
      window.removeEventListener('click', start, true);
      window.removeEventListener('keydown', start, true);
    };
  }, [soundWaiting]);

  /* ------------------------------- actions ------------------------------- */

  // When a tap moves a card, the next card slides under the finger: a second tap right behind it is the same tap.
  const lastMove = useRef(Number.NEGATIVE_INFINITY);
  const settled = () => performance.now() - lastMove.current >= DOUBLE_TAP_MS;
  /** Run a store action unless the board has only just moved; show its refusal, if any. */
  const act = (run: () => Result<unknown, RestaurantError>, moves = true): boolean => {
    if (!settled()) return false;
    const result = run();
    if (!result.ok) toast.error(tr(errorMessage(result.error)));
    else if (moves) lastMove.current = performance.now();
    return result.ok;
  };
  const onStart = (ticket: KdsTicket) => void act(() => startLines(ticket.orderId, ticket.batchId, ticket.station));
  const onBump = (ticket: KdsTicket) => void act(() => bumpTicket(ticket.orderId, ticket.batchId, ticket.station));
  const onRecall = (ticket: KdsTicket) => void act(() => recallTicket(ticket.orderId, ticket.batchId, ticket.station));
  const onLine = (ticket: KdsTicket, line: OrderLine, to: 'ready' | 'preparing') => {
    // Ticking the last open line finishes the ticket, which then leaves for the ready lane.
    const finishes = to === 'ready' && ticket.lines.every((other) => other.id === line.id || (other.status !== 'sent' && other.status !== 'preparing'));
    void act(() => setLineStatus(orderIdOfLine(getRestaurant(), ticket, line.id), line.id, to), finishes);
  };
  const onServe = (ticket: KdsTicket) => {
    const data = getRestaurant();
    const lines = ticket.lines.filter((line) => line.status === 'ready').map((line) => ({ orderId: orderIdOfLine(data, ticket, line.id), lineId: line.id }));
    if (act(() => serveTicket(ticket.orderId, ticket.batchId, ticket.station))) setServed({ key: ticket.key, ticketNo: ticket.ticketNo, lines, at: Date.now() });
  };
  const undoServe = () => {
    if (!served || !settled()) return;
    for (const { orderId, lineId } of served.lines) {
      const result = setLineStatus(orderId, lineId, 'ready');
      if (!result.ok) {
        toast.error(tr(errorMessage(result.error)));
        break;
      }
    }
    lastMove.current = performance.now();
    setServed(null);
  };
  const onDismiss = (ticket: KdsTicket) => {
    if (!settled()) return;
    lastMove.current = performance.now();
    setDismissed((keys) => new Set(keys).add(ticket.key));
  };
  const undoable = served !== null && now - served.at < UNDO_SERVE_MS ? served : null;

  /* -------------------------------- layout ------------------------------- */

  const wide = useMediaQuery('(min-width: 1024px)');
  const phone = !useMediaQuery('(min-width: 640px)');
  // Until the cook chooses, the totals panel is docked only where three columns of tickets still fit beside it.
  const roomy = useMediaQuery('(min-width: 1536px)');
  const allDayChoice = useKdsPrefs((s) => s.allDayOpen);
  const setAllDayOpen = useKdsPrefs((s) => s.setAllDayOpen);
  const allDayOpen = allDayChoice ?? roomy;
  const [pane, setPane] = useState<Pane>('active');
  const allDayId = useId();
  const paneId = useId();

  const selectView = (next: StationView) => {
    patchParams({ station: next });
    // The "handed over" notice belongs to the board it happened on.
    setServed(null);
  };

  const stationTabs: TabItem<StationView>[] = STATION_VIEWS.map((id) => ({
    id,
    label: tr(STATION_SHORT_LABELS[id]),
    icon: STATION_ICONS[id],
    testId: `kds-station-${id}`,
    badge: <OpenBadge counts={viewCounts(counts, id)} selected={id === view} />,
  }));

  const card = (ticket: KdsTicket) => (
    <TicketCard
      key={ticket.key}
      ticket={ticket}
      showStation={view === 'all'}
      canWork={canWork(ticket.station)}
      canServe={canServe}
      onStart={onStart}
      onBump={onBump}
      onRecall={onRecall}
      onServe={onServe}
      onLine={onLine}
      onDismiss={onDismiss}
    />
  );

  const nothingAtAll = lanes.active.length === 0 && lanes.ready.length === 0;
  const activeLane =
    lanes.active.length > 0 ? (
      <div data-testid="kds-active-lane" className="grid grid-cols-[repeat(auto-fill,minmax(min(18rem,100%),1fr))] items-start gap-3">
        {lanes.active.map(card)}
      </div>
    ) : (
      <div data-testid="kds-empty" className="grid min-h-full place-items-center">
        <EmptyState
          icon={nothingAtAll ? PartyPopper : CircleCheckBig}
          title={<span className="text-lg">{tr(nothingAtAll ? m.emptyTitle : m.emptyActiveTitle)}</span>}
          description={<span className="text-[15px]">{tr(nothingAtAll ? m.emptyBody : m.emptyActiveBody)}</span>}
          action={
            nothingAtAll && canOrder ? (
              <LinkButton to={path('pos')} size="lg" className="h-12 text-base">
                {tr(m.openPos)}
              </LinkButton>
            ) : undefined
          }
        />
      </div>
    );

  const undoBar = undoable ? (
    <div role="status" data-testid="kds-undo-serve" className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-line bg-surface py-1.5 ps-3 pe-1.5">
      <p className="min-w-0 text-[15px] font-medium text-ink">{tr(m.servedNotice, { no: `#${undoable.ticketNo}` })}</p>
      <Button size="lg" icon={Undo2} flipIcon onClick={undoServe} className="h-12 shrink-0 text-base">
        {tr(m.undo)}
      </Button>
    </div>
  ) : null;

  const readyLane = (
    <>
      {undoBar}
      {lanes.ready.length > 0 ? (
        lanes.ready.map(card)
      ) : (
        <div data-testid="kds-ready-empty" className="px-2 py-8 text-center">
          <p className="text-base font-medium text-ink-2">{tr(m.readyEmpty)}</p>
          <p className="mt-1 text-[15px] text-ink-3">{tr(m.readyEmptyHint)}</p>
        </div>
      )}
    </>
  );

  return (
    // On a wide screen the lanes scroll side by side under a fixed header; on a narrow one the whole page scrolls.
    <div data-testid="kds-board" data-station-view={view} className={cn('flex flex-col bg-canvas', wide ? 'h-full min-h-0' : 'min-h-full')}>
      <header className="shrink-0 border-b border-line bg-surface px-3 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <StationHeading view={view} title={stationTitle} />
          {phone ? (
            // Three tabs with their counts do not fit a phone: equal segments instead, the counters sit right below.
            <SegmentedControl<StationView>
              label={tr(m.stationSwitch)}
              size="touch"
              block
              className="w-full"
              value={view}
              onChange={selectView}
              options={STATION_VIEWS.map((id) => ({ value: id, label: tr(STATION_SHORT_LABELS[id]), icon: STATION_ICONS[id], testId: `kds-station-${id}` }))}
            />
          ) : (
            <Tabs<StationView> label={tr(m.stationSwitch)} variant="pills" size="touch" tabs={stationTabs} value={view} onChange={selectView} />
          )}
          <AveragePrep average={average} className="sm:ms-auto" />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <StateCounters counts={shown} className="max-sm:w-full" />
          <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
            <SoundControl />
            <SoldOutControl view={view} />
            {wide ? (
              <Button
                size="lg"
                variant={allDayOpen ? 'outline' : 'secondary'}
                icon={ListChecks}
                aria-pressed={allDayOpen}
                aria-controls={allDayOpen ? allDayId : undefined}
                title={tr(allDayOpen ? m.hideAllDay : m.showAllDay)}
                data-testid="kds-all-day-toggle"
                onClick={() => setAllDayOpen(!allDayOpen)}
                className={cn('h-12 px-4 text-base', allDayOpen && 'bg-accent-soft')}
              >
                {tr(m.allDay)}
              </Button>
            ) : null}
            {/* Below 640px the shell keeps its language and theme switches in the navigation drawer: keep them one tap away here. */}
            <LanguageToggle className="h-12 px-3 text-base sm:hidden" />
            <ThemeToggle className="size-12 sm:hidden" />
          </div>
        </div>
      </header>

      {soundWaiting ? (
        <Alert
          tone="warn"
          icon={BellRing}
          title={tr(m.soundBlockedTitle)}
          className="mx-3 mt-3 shrink-0 text-[15px] sm:mx-4"
          action={
            <Button size="lg" variant="primary" onClick={() => void unlockAudio()} className="h-12 text-base" data-testid="kds-sound-start">
              {tr(m.startSound)}
            </Button>
          }
        >
          {tr(m.soundBlockedBody)}
        </Alert>
      ) : null}

      {wide ? (
        <div className="flex min-h-0 flex-1">
          <Lane label={tr(m.inProgress)} className="min-w-0 flex-1">
            {activeLane}
          </Lane>
          <Lane
            label={tr(m.readyLane)}
            heading={<LaneHeading icon={CircleCheckBig} title={tr(m.readyLane)} count={lanes.ready.length} />}
            className="w-80 shrink-0 border-s border-line"
            testId="kds-ready-lane"
            stack
          >
            {readyLane}
          </Lane>
          {allDayOpen ? <AllDayPanel id={allDayId} rows={allDay} showStation={view === 'all'} className="w-60 shrink-0 border-s border-line xl:w-64" /> : null}
        </div>
      ) : (
        <>
          <div className="sticky top-0 z-10 shrink-0 border-b border-line bg-surface px-3">
            <Tabs<Pane>
              label={tr(m.panes)}
              size="touch"
              panelId={paneId}
              value={pane}
              onChange={setPane}
              className="border-b-0"
              tabs={[
                { id: 'active', label: tr(m.inProgress), badge: <PaneCount n={lanes.active.length} />, testId: 'kds-pane-active' },
                { id: 'ready', label: tr(m.readyLaneShort), badge: <PaneCount n={lanes.ready.length} />, testId: 'kds-pane-ready' },
                { id: 'allDay', label: tr(m.allDay), testId: 'kds-pane-all-day' },
              ]}
            />
          </div>
          <div id={paneId} role="tabpanel" className="flex flex-1 flex-col">
            {pane === 'allDay' ? (
              <AllDayPanel rows={allDay} showStation={view === 'all'} className="flex-1" />
            ) : pane === 'ready' ? (
              <Lane label={tr(m.readyLane)} className="flex-1" testId="kds-ready-lane" stack flow>
                {readyLane}
              </Lane>
            ) : (
              <Lane label={tr(m.inProgress)} className="flex-1" flow>
                {activeLane}
              </Lane>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** The station this screen shows, as the page heading. */
function StationHeading({ view, title }: { view: StationView; title: string }) {
  const Icon = STATION_ICONS[view];
  return (
    <h1 data-testid="kds-station-title" className="flex min-w-0 items-center gap-2 text-xl font-semibold text-ink">
      <Icon className="size-6 shrink-0 text-accent-ink" aria-hidden="true" />
      <span className="truncate">{title}</span>
    </h1>
  );
}

/** Open tickets of a station on its tab, flagged when some of them are delayed. */
function OpenBadge({ counts, selected }: { counts: KdsStationCounts; selected: boolean }) {
  const { tr } = useI18n();
  const late = counts.delayed > 0;
  return (
    <span
      title={late ? tr(m.openTicketsDelayed, { n: counts.active, late: counts.delayed }) : tr(m.openTickets, { n: counts.active })}
      className={cn(
        // `relative` keeps the screen-reader text inside the badge, so the tab strip can clip it when it scrolls.
        'relative inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-2 text-[15px] font-semibold',
        // The tab strip is sunken and the selected tab is a surface: the quiet badge takes the other of the two.
        late ? 'bg-bad text-surface' : selected ? 'bg-sunken text-ink-2' : 'bg-surface text-ink-2',
      )}
    >
      {late ? <TriangleAlert className="size-4 shrink-0" aria-hidden="true" /> : null}
      <span className="num">{counts.active}</span>
      <span className="sr-only">{late ? tr(m.openTicketsDelayed, { n: counts.active, late: counts.delayed }) : tr(m.openTickets, { n: counts.active })}</span>
    </span>
  );
}

function PaneCount({ n }: { n: number }) {
  return <span className="num inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-sunken px-2 text-[15px] font-semibold text-ink-2">{n}</span>;
}

/** Mean time from firing to the bump, for the tickets completed today at this view's stations. */
function AveragePrep({ average, className }: { average: PrepAverage; className?: string }) {
  const { tr } = useI18n();
  return (
    <p
      data-testid="kds-average-prep"
      title={average.seconds === null ? tr(m.avgPrepNone) : tr(m.avgPrepCount, { n: average.tickets })}
      className={cn('flex flex-wrap items-baseline gap-x-2 text-[15px] text-ink-2', className)}
    >
      <span>{tr(m.avgPrep)}</span>
      {average.seconds === null ? (
        <span className="font-medium text-ink-3">—</span>
      ) : (
        <span className="num text-xl font-bold text-ink">{formatElapsed(average.seconds)}</span>
      )}
      {average.seconds === null ? <span className="sr-only">{tr(m.avgPrepNone)}</span> : null}
    </p>
  );
}

function LaneHeading({ icon: Icon, title, count }: { icon: typeof CircleCheckBig; title: string; count: number }) {
  return (
    <h2 className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-3 py-2.5 text-lg font-semibold text-ink">
      <Icon className="size-5 shrink-0 text-good" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span className="num inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-sunken px-2 text-[15px] text-ink-2">{count}</span>
    </h2>
  );
}

interface LaneProps {
  /** Accessible name of the region. */
  label: string;
  heading?: ReactNode;
  /** One column of cards rather than a grid. */
  stack?: boolean;
  /** Grow with the cards and let the page scroll, instead of scrolling inside the lane. */
  flow?: boolean;
  testId?: string;
  className?: string;
  children: ReactNode;
}

/** A column of the board. */
function Lane({ label, heading, stack = false, flow = false, testId, className, children }: LaneProps) {
  return (
    <section aria-label={label} data-testid={testId} className={cn('flex flex-col', !flow && 'min-h-0', className)}>
      {heading}
      <div className={cn('flex-1 p-3', !flow && 'scrollbar-thin min-h-0 overflow-y-auto overscroll-contain', stack && 'flex flex-col gap-3')}>{children}</div>
    </section>
  );
}
