/**
 * One kitchen ticket: the lines fired together to one station, with its
 * urgency band, timer and the taps that move it along.
 */
import { Ban, Check, CheckCheck, Circle, CircleCheck, Eye, HandPlatter, MessageSquareWarning, PackageCheck, Play, Split, Undo2, UserRound, UsersRound } from 'lucide-react';
import { findUser } from '@/core/auth';
import { formatElapsed } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { Button, cn } from '@/core/ui';
import { DELIVERY_CHANNEL_LABELS, KDS_STATE_LABELS, ORDER_MODE_LABELS, rc, STATION_LABELS, type KdsTicket, type OrderLine } from '@/sectors/restaurant/data';
import { m, STATION_IN_SENTENCE } from '../messages';
import { MODE_ICONS, STATE_VISUALS, STATION_ICONS } from '../visuals';

export interface TicketCardProps {
  ticket: KdsTicket;
  /** Name the station on the card (the pass view mixes both stations). */
  showStation: boolean;
  /** The signed-in role works this ticket's station: start, bump, recall, tick lines. */
  canWork: boolean;
  /** The signed-in role may hand ready tickets over. */
  canServe: boolean;
  onStart: (ticket: KdsTicket) => void;
  onBump: (ticket: KdsTicket) => void;
  onRecall: (ticket: KdsTicket) => void;
  onServe: (ticket: KdsTicket) => void;
  /** Tick one line ready, or put it back to preparing. */
  onLine: (ticket: KdsTicket, line: OrderLine, to: 'ready' | 'preparing') => void;
  /** Take a cancellation notice off this screen. */
  onDismiss: (ticket: KdsTicket) => void;
}

export function TicketCard({ ticket, showStation, canWork, canServe, onStart, onBump, onRecall, onServe, onLine, onDismiss }: TicketCardProps) {
  const { tr } = useI18n();
  const visual = STATE_VISUALS[ticket.state];
  const ready = ticket.state === 'ready';
  const stateLabel = ticket.cancelled ? tr(m.cancelledTitle) : tr(KDS_STATE_LABELS[ticket.state]);

  return (
    <article
      data-testid="kds-ticket"
      data-ticket-key={ticket.key}
      data-ticket-no={ticket.ticketNo}
      data-state={ticket.cancelled ? 'cancelled' : ticket.state}
      data-station={ticket.station}
      aria-label={tr(m.ticketLabel, { no: ticket.ticketNo, state: stateLabel })}
      className={cn(
        // `shrink-0`: in the ready lane the cards are a flex column, and a card must never be squeezed shut.
        'relative flex min-w-0 shrink-0 flex-col overflow-hidden rounded-xl border-2 bg-surface',
        ticket.cancelled ? 'border-line-strong' : visual.frame,
      )}
    >
      {ticket.cancelled ? <CancelledBand /> : <StateBand ticket={ticket} />}
      <TicketIdentity ticket={ticket} showStation={showStation} />

      <ul aria-label={tr(m.linesList, { no: ticket.ticketNo })} className="flex-1 divide-y divide-line border-t border-line">
        {ticket.lines.map((line) => (
          <TicketLine
            key={line.id}
            line={line}
            // Lines are ticked one by one while the ticket is being made; a ready ticket is recalled as a whole.
            interactive={canWork && !ready && !ticket.cancelled}
            showReady={!ready}
            onToggle={(to) => onLine(ticket, line, to)}
          />
        ))}
      </ul>

      <div className="flex flex-wrap gap-2 border-t border-line p-3">
        {ticket.cancelled ? (
          <Button size="touch" block icon={Check} onClick={() => onDismiss(ticket)} data-testid="kds-dismiss">
            {tr(m.clearNotice)}
          </Button>
        ) : ready ? (
          <>
            {canServe ? (
              <Button
                size="touch"
                variant="primary"
                icon={ticket.mode === 'dine_in' ? HandPlatter : PackageCheck}
                className="min-w-fit flex-[2] px-3"
                onClick={() => onServe(ticket)}
                data-testid="kds-serve"
              >
                {tr(ticket.mode === 'dine_in' ? m.served : m.handedOver)}
              </Button>
            ) : null}
            {canWork ? (
              <Button size="touch" icon={Undo2} flipIcon className="min-w-fit flex-1 px-3" onClick={() => onRecall(ticket)} data-testid="kds-recall">
                {tr(m.recall)}
              </Button>
            ) : null}
          </>
        ) : canWork ? (
          ticket.started ? (
            <Button size="touch" variant="primary" block icon={CheckCheck} onClick={() => onBump(ticket)} data-testid="kds-bump">
              {tr(m.bump)}
            </Button>
          ) : (
            <>
              <Button size="touch" variant="primary" icon={Play} className="min-w-fit flex-[3] px-3" onClick={() => onStart(ticket)} data-testid="kds-start">
                {tr(m.start)}
              </Button>
              <Button size="touch" icon={CheckCheck} className="min-w-fit flex-[2] px-3" onClick={() => onBump(ticket)} data-testid="kds-bump">
                {tr(m.bump)}
              </Button>
            </>
          )
        ) : (
          <p data-testid="kds-view-only" className="flex min-h-12 items-center gap-2 text-[15px] text-ink-2">
            <Eye className="size-5 shrink-0" aria-hidden="true" />
            <span>{tr(m.viewOnly, { station: tr(STATION_IN_SENTENCE[ticket.station]) })}</span>
          </p>
        )}
      </div>

      {ticket.state === 'delayed' ? (
        // The loud state: the frame pulses, unless the device asks for reduced motion.
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] ring-4 ring-bad/70 ring-inset motion-safe:animate-pulse" />
      ) : null}
    </article>
  );
}

/** Colour band, icon and label of the urgency state, with the timer. */
function StateBand({ ticket }: { ticket: KdsTicket }) {
  const { tr } = useI18n();
  const visual = STATE_VISUALS[ticket.state];
  const Icon = visual.icon;
  const ready = ticket.state === 'ready';
  return (
    <div className={cn('flex items-center justify-between gap-3 px-3 py-2', visual.band)}>
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-lg font-semibold">
          <Icon className="size-6 shrink-0" aria-hidden="true" />
          <span data-testid="kds-ticket-state">{tr(KDS_STATE_LABELS[ticket.state])}</span>
        </p>
        {ticket.state === 'delayed' ? (
          <p className="flex flex-wrap items-baseline gap-x-1.5 text-[15px] font-medium">
            <span>{tr(m.overBy)}</span>
            <span className="num font-semibold" data-testid="kds-ticket-overdue">
              {formatElapsed(ticket.overdueSeconds)}
            </span>
          </p>
        ) : ready ? (
          <p className="flex flex-wrap items-baseline gap-x-1.5 text-[15px] font-medium">
            <span>{tr(m.madeIn)}</span>
            <span className="num font-semibold">{formatElapsed(ticket.elapsedSeconds)}</span>
          </p>
        ) : null}
      </div>
      <div className="shrink-0 text-end">
        <p role="timer" aria-label={tr(ready ? m.waitingLabel : m.elapsedLabel)} className="text-[1.75rem] leading-none font-bold">
          {/* The digits read left to right; the block itself stays in the page direction so it hugs the card's edge. */}
          <span className="num" data-testid="kds-ticket-timer">
            {formatElapsed(ready ? ticket.waitingSeconds : ticket.elapsedSeconds)}
          </span>
        </p>
        <p className="mt-1 text-[15px] leading-tight font-medium">{ready ? tr(m.waiting) : tr(m.target, { n: ticket.targetMinutes })}</p>
      </div>
    </div>
  );
}

/** A cancellation left nothing to make: tell the station to stop. */
function CancelledBand() {
  const { tr } = useI18n();
  return (
    <div role="alert" className="flex items-center gap-3 bg-sunken px-3 py-2 text-ink">
      <Ban className="size-6 shrink-0 text-bad" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-lg font-semibold" data-testid="kds-ticket-state">
          {tr(m.cancelledTitle)}
        </p>
        <p className="text-[15px] font-medium text-ink-2">{tr(m.cancelledBody)}</p>
      </div>
    </div>
  );
}

/** Ticket number, where the order goes and who took it. */
function TicketIdentity({ ticket, showStation }: { ticket: KdsTicket; showStation: boolean }) {
  const { tr, L } = useI18n();
  const ModeIcon = MODE_ICONS[ticket.mode];
  const StationIcon = STATION_ICONS[ticket.station];
  const waiter = findUser(ticket.waiterId);
  const waiterName = waiter ? L(waiter) : ticket.waiterId;
  const modeLabel = tr(ORDER_MODE_LABELS[ticket.mode]);
  // Where the food goes is the headline; the order mode follows when the headline is not the mode itself.
  const atTable = ticket.mode === 'dine_in' && ticket.tableLabel !== undefined;
  const viaChannel = ticket.mode === 'delivery' && ticket.channel !== undefined;
  const modeIsHeadline = !atTable && !viaChannel;
  const bills = ticket.orderIds.length;
  return (
    <div className="flex items-start gap-3 px-3 py-2.5">
      <p className="num text-[1.75rem] leading-none font-bold text-ink" data-testid="kds-ticket-no">
        #{ticket.ticketNo}
      </p>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-lg leading-tight font-semibold text-ink">
          <ModeIcon className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
          <span className="min-w-0 truncate" data-testid="kds-ticket-where">
            {atTable ? (
              <>
                {tr(m.table)} <span className="num">{ticket.tableLabel}</span>
              </>
            ) : viaChannel ? (
              tr(DELIVERY_CHANNEL_LABELS[ticket.channel!])
            ) : (
              modeLabel
            )}
          </span>
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[15px] text-ink-2">
          {modeIsHeadline ? null : <span>{modeLabel}</span>}
          {ticket.carPlate ? <span className="num font-semibold text-ink">{ticket.carPlate}</span> : null}
          {ticket.externalRef ? <span className="num font-semibold text-ink">{ticket.externalRef}</span> : null}
          {ticket.customerName ? (
            <span dir="auto" className="min-w-0 truncate">
              {ticket.customerName}
            </span>
          ) : null}
          {ticket.guests !== undefined && ticket.mode === 'dine_in' ? (
            <span className="inline-flex items-center gap-1" title={tr(rc.guests)}>
              <UsersRound className="size-4 shrink-0" aria-hidden="true" />
              <span className="sr-only">{tr(rc.guests)}</span>
              <span className="num">{ticket.guests}</span>
            </span>
          ) : null}
          <span className="inline-flex min-w-0 items-center gap-1" title={tr(m.takenBy)}>
            <UserRound className="size-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">{tr(m.takenBy)}</span>
            <span className="min-w-0 truncate" data-testid="kds-ticket-waiter">
              {waiterName}
            </span>
          </span>
          {showStation ? (
            <span className="inline-flex items-center gap-1 font-medium text-ink" data-testid="kds-ticket-station">
              <StationIcon className="size-4 shrink-0" aria-hidden="true" />
              <span>{tr(STATION_LABELS[ticket.station])}</span>
            </span>
          ) : null}
          {bills > 1 ? (
            <span className="inline-flex items-center gap-1">
              <Split className="size-4 shrink-0" aria-hidden="true" />
              <span>{bills === 2 ? tr(m.splitTwoBills) : tr(m.splitBills, { n: bills })}</span>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface TicketLineProps {
  line: OrderLine;
  /** The line can be ticked ready (and un-ticked) with a tap. */
  interactive: boolean;
  /** Mark lines that are already ready (not needed once the whole ticket is). */
  showReady: boolean;
  onToggle: (to: 'ready' | 'preparing') => void;
}

function TicketLine({ line, interactive, showReady, onToggle }: TicketLineProps) {
  const { tr, L } = useI18n();
  const cancelled = line.status === 'void';
  const served = line.status === 'served';
  const lineReady = line.status === 'ready';
  const done = lineReady && showReady;
  const tappable = interactive && (line.status === 'sent' || line.status === 'preparing' || lineReady);
  const name = L(line);
  const sizeName = line.size ? L(line.size) : '';

  const body = (
    <>
      <span className="mt-0.5 shrink-0">
        {cancelled ? (
          <Ban className="size-6 text-bad" aria-hidden="true" />
        ) : lineReady || served ? (
          <CircleCheck className={cn('size-6', done || served ? 'text-good' : 'text-ink-3')} aria-hidden="true" />
        ) : (
          <Circle className={cn('size-6', tappable ? 'text-ink-2' : 'text-line-strong')} aria-hidden="true" />
        )}
      </span>
      <span className={cn('num w-9 shrink-0 text-xl leading-7 font-bold', cancelled || served || done ? 'text-ink-3' : 'text-ink')}>{line.qty}×</span>
      <span className="block min-w-0 flex-1">
        <span className={cn('block text-[17px] leading-7 font-semibold', cancelled ? 'text-ink-3 line-through' : served || done ? 'text-ink-2' : 'text-ink')}>
          {name}
          {sizeName ? <span className="font-medium text-ink-2"> {sizeName}</span> : null}
        </span>
        {line.modifiers.length > 0 ? (
          <span className={cn('mt-1 flex flex-wrap gap-1.5', cancelled && 'opacity-60')}>
            {line.modifiers.map((modifier) => (
              <span key={modifier.optionId} className={cn('rounded-md bg-sunken px-2 py-0.5 text-[15px] leading-6 text-ink', cancelled && 'line-through')}>
                {L(modifier)}
              </span>
            ))}
          </span>
        ) : null}
        {line.note ? (
          <span
            data-testid="kds-line-note"
            className={cn(
              'mt-1.5 flex items-start gap-2 rounded-md border-s-4 border-warn-fill bg-warn-soft px-2 py-1.5 text-base leading-6 font-semibold text-ink',
              cancelled && 'opacity-60',
            )}
          >
            <MessageSquareWarning className="mt-0.5 size-5 shrink-0 text-warn" aria-hidden="true" />
            <span className="min-w-0">
              <span className="sr-only">{tr(m.kitchenNote)}: </span>
              <span dir="auto" className={cn(cancelled && 'line-through')}>
                {line.note}
              </span>
            </span>
          </span>
        ) : null}
        {cancelled ? (
          <span className="mt-1 block text-[15px] font-semibold text-bad" data-testid="kds-line-cancelled">
            {tr(m.lineCancelled)}
          </span>
        ) : served ? (
          <span className="mt-0.5 block text-[15px] font-medium text-good">{tr(m.lineServed)}</span>
        ) : done ? (
          <span className="mt-0.5 block text-[15px] font-medium text-good">{tr(m.lineReady)}</span>
        ) : null}
        {tappable ? <span className="sr-only">{tr(lineReady ? m.undoLineReady : m.markLineReady)}</span> : null}
      </span>
    </>
  );

  const layout = 'flex w-full min-h-14 items-start gap-2.5 px-3 py-2.5 text-start';
  return (
    <li data-testid="kds-line" data-line-status={line.status}>
      {tappable ? (
        <button
          type="button"
          aria-pressed={lineReady}
          title={tr(lineReady ? m.undoLineReady : m.markLineReady)}
          onClick={() => onToggle(lineReady ? 'preparing' : 'ready')}
          className={cn(layout, 'transition-colors hover:bg-canvas focus-visible:outline-offset-[-2px] active:bg-sunken')}
        >
          {body}
        </button>
      ) : (
        <div className={layout}>{body}</div>
      )}
    </li>
  );
}
