/**
 * Split a bill evenly: choose the number of guests, see each share (they add up to the total exactly; the first
 * guests carry the extra baisa), and take each guest's share by cash — with that guest's own change — or card.
 * The payments are recorded together, in one `payOrder`, once every guest has paid.
 */
import { useEffect, useId, useRef } from 'react';
import { scrollToInPage } from '@/core/lib/scroll';
import { CircleCheck, CircleDashed, HandCoins, RotateCcw, Undo2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import { Alert, Button, cn, EmptyState, IconButton, Money, QtyStepper } from '@/core/ui';
import { m as pos } from '../messages';
import { amountText, readAmount, shareChange, type ShareTender } from './lib';
import { m } from './messages';
import { TenderEntry, type TenderMessage } from './TenderEntry';

/** Largest party the data layer splits a bill between. */
export const MAX_SPLIT_GUESTS = 60;
const QUICK_GUESTS = [2, 3, 4, 5, 6] as const;

export interface SplitEvenlyProps {
  total: Baisa;
  guests: number;
  onGuests: (guests: number) => void;
  shares: readonly Baisa[];
  collected: readonly (ShareTender | null)[];
  onCollect: (index: number, tender: ShareTender | null) => void;
  onReset: () => void;
  /** The guest whose share is being taken. */
  active: number | null;
  onActive: (index: number | null) => void;
  /** The signed-in role takes payment and a shift is open. */
  mayCollect: boolean;
  /** The signed-in role takes payment at all (a waiter does not). */
  mayPay: boolean;
  /** A collected share no longer matches the bill. */
  stale: boolean;
  /** The tender being keyed for the active guest (recorded from the dialog's footer). */
  entry: ShareEntryState;
  onEntry: (entry: ShareEntryState) => void;
}

/** What is being keyed for the guest whose share is taken. */
export interface ShareEntryState {
  method: 'cash' | 'card';
  text: string;
  reference: string;
}

export const EMPTY_SHARE_ENTRY: ShareEntryState = { method: 'cash', text: '', reference: '' };

/** The tender keyed for a share, once it covers the share (cash at least the share; a card exactly the share). */
export function shareEntryTender(entry: ShareEntryState, share: Baisa): ShareTender | null {
  if (entry.method === 'card') {
    const reference = entry.reference.trim();
    return { method: 'card', share, amount: share, ...(reference ? { reference } : {}) };
  }
  const reading = readAmount(entry.text);
  if (reading.kind !== 'amount' || reading.value < share) return null;
  return { method: 'cash', share, amount: reading.value };
}

export function SplitEvenly({ total, guests, onGuests, shares, collected, onCollect, onReset, active, onActive, mayCollect, mayPay, stale, entry, onEntry }: SplitEvenlyProps) {
  const { tr, money } = useI18n();
  const labelId = useId();
  const paidCount = collected.filter(Boolean).length;
  const locked = paidCount > 0;
  const activeShare = active !== null ? shares[active] : undefined;

  return (
    <div className="grid gap-x-6 gap-y-5 md:grid-cols-2" data-testid="split-evenly">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2">
          <p id={labelId} className="text-[15px] font-medium text-ink">
            {tr(m.guestsCount)}
          </p>
          <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-center gap-2">
            {QUICK_GUESTS.map((count) => (
              <button
                key={count}
                type="button"
                disabled={locked}
                aria-pressed={guests === count}
                onClick={() => onGuests(count)}
                data-testid={`split-guests-${count}`}
                className={cn(
                  'num size-14 rounded-xl border-2 text-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                  guests === count ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink not-disabled:hover:border-line-strong not-disabled:active:bg-sunken',
                )}
              >
                {count}
              </button>
            ))}
            <QtyStepper size="lg" label={tr(m.guestsCount)} value={guests} onChange={onGuests} min={2} max={MAX_SPLIT_GUESTS} disabled={locked} />
          </div>
          {locked ? (
            <Button size="lg" icon={RotateCcw} onClick={onReset} className="h-12 self-start px-4" data-testid="split-start-again">
              {tr(m.startAgain)}
            </Button>
          ) : null}
        </div>

        {stale ? <Alert tone="bad">{tr(m.sharesChanged)}</Alert> : null}

        <section aria-label={tr(m.shares)} className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-base font-semibold text-ink">{tr(m.shares)}</h3>
            <span className="text-[15px] font-medium text-ink-2" data-testid="split-shares-progress">
              {tr(m.sharesPaid, { paid: paidCount, total: guests })}
            </span>
          </div>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line" data-testid="split-shares">
            {shares.map((share, index) => {
              const tender = collected[index] ?? null;
              const selected = index === active;
              return (
                <ShareRow
                  key={index}
                  index={index}
                  share={share}
                  tender={tender}
                  selected={selected}
                  mayCollect={mayCollect}
                  onTake={() => onActive(index)}
                  onUndo={() => onCollect(index, null)}
                />
              );
            })}
          </ul>
          <p className="text-[15px] leading-snug text-ink-2">{tr(m.sharesNote, { total: money(total) })}</p>
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        {!mayPay ? (
          <Alert tone="info">{tr(pos.payCashierOnly)}</Alert>
        ) : active !== null && activeShare !== undefined ? (
          <ShareEntry
            index={active}
            share={activeShare}
            entry={entry}
            onEntry={onEntry}
            onRecord={() => {
              const tender = shareEntryTender(entry, activeShare);
              if (tender) onCollect(active, tender);
            }}
          />
        ) : paidCount === guests && !stale ? (
          <Alert tone="good" icon={CircleCheck}>
            {tr(m.allSharesPaid)}
          </Alert>
        ) : mayCollect ? (
          <EmptyState icon={HandCoins} title={tr(m.chooseGuest)} description={tr(m.payWhenAll)} className="rounded-xl border border-dashed border-line py-10" />
        ) : null}
      </div>
    </div>
  );
}

interface ShareRowProps {
  index: number;
  share: Baisa;
  tender: ShareTender | null;
  selected: boolean;
  mayCollect: boolean;
  onTake: () => void;
  onUndo: () => void;
}

/** One guest's share. Unpaid, the whole row is one big tap target that brings up its payment; paid, it can be undone. */
function ShareRow({ index, share, tender, selected, mayCollect, onTake, onUndo }: ShareRowProps) {
  const { tr } = useI18n();
  const body = (
    <>
      <span className={cn('num grid size-9 shrink-0 place-items-center rounded-full text-base font-bold', tender ? 'bg-good-soft text-good' : 'bg-sunken text-ink-2')}>{index + 1}</span>
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block text-[15px] font-semibold whitespace-nowrap text-ink">{tr(m.guestN, { n: index + 1 })}</span>
        <ShareStatus tender={tender} />
      </span>
      <Money value={share} strong tone="none" className="shrink-0 text-base text-ink" />
    </>
  );
  return (
    <li className={cn('flex items-stretch', selected && 'bg-accent-soft/60')} data-testid="split-share" data-paid={tender ? '' : undefined}>
      {!tender && mayCollect ? (
        <button
          type="button"
          aria-label={tr(m.takeShare, { n: index + 1 })}
          aria-pressed={selected}
          onClick={onTake}
          className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 ps-3 pe-2 text-start transition-colors hover:bg-accent-soft/40 active:bg-accent-soft"
          data-testid="split-share-take"
        >
          {body}
          <span
            aria-hidden="true"
            className={cn(
              'flex h-11 shrink-0 items-center gap-1.5 rounded-md border px-3 text-[15px] font-semibold',
              selected ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong bg-surface text-ink',
            )}
          >
            <HandCoins className="size-4 shrink-0" />
            <span className="max-sm:hidden">{tr(m.takeShareShort)}</span>
          </span>
        </button>
      ) : (
        <div className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 ps-3 pe-2">
          {body}
          {tender ? <IconButton icon={Undo2} size="lg" label={tr(m.undoShare, { n: index + 1 })} onClick={onUndo} className="size-12 shrink-0" data-testid="split-share-undo" /> : null}
        </div>
      )}
    </li>
  );
}

/** How a guest paid: icon + label. */
function ShareStatus({ tender }: { tender: ShareTender | null }) {
  const { tr, amount } = useI18n();
  if (!tender) {
    return (
      <span className="flex items-center gap-1 text-[15px] text-ink-2">
        <CircleDashed className="size-4 shrink-0" aria-hidden="true" />
        {tr(m.shareUnpaid)}
      </span>
    );
  }
  const change = shareChange(tender);
  const text =
    tender.method === 'card'
      ? tender.reference
        ? tr(m.sharePaidCardRef, { ref: tender.reference })
        : tr(m.sharePaidCard)
      : change > 0
        ? tr(m.sharePaidCash, { tendered: amount(tender.amount), change: amount(change) })
        : tr(m.sharePaidCashExact);
  return (
    <span className="flex items-center gap-1 text-[15px] text-good">
      <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">{text}</span>
    </span>
  );
}

/** Taking one guest's share: cash with that guest's change, or card at the exact share. Recorded from the footer. */
function ShareEntry({ index, share, entry, onEntry, onRecord }: { index: number; share: Baisa; entry: ShareEntryState; onEntry: (entry: ShareEntryState) => void; onRecord: () => void }) {
  const { tr, money } = useI18n();
  const reading = entry.method === 'card' ? null : readAmount(entry.text);
  const section = useRef<HTMLElement>(null);
  // Stacked on a phone, the entry sits under the list: bring it up when a guest is chosen.
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) scrollToInPage(section.current, 8);
  }, [index]);

  let message: TenderMessage | null = entry.method === 'card' ? { tone: 'info', text: tr(m.shareDue, { n: index + 1, amount: money(share) }) } : null;
  if (reading) {
    if (reading.kind === 'empty') message = { tone: 'info', text: tr(m.shareKeyCash, { n: index + 1, amount: money(share) }) };
    else if (reading.kind === 'invalid') message = { tone: 'bad', text: tr(common.invalidAmount) };
    else if (reading.value < share) message = { tone: 'bad', text: tr(m.cashBelowShare, { amount: money(share) }) };
    else if (reading.value > share) message = { tone: 'good', text: tr(m.changeIs, { amount: money(reading.value - share) }) };
    else message = { tone: 'good', text: tr(m.sharePaidCashExact) };
  }

  return (
    <section ref={section} className="flex flex-col gap-3" aria-label={tr(m.guestN, { n: index + 1 })} data-testid="split-share-entry">
      <TenderEntry
        methods={['cash', 'card']}
        method={entry.method}
        onMethod={(next) => {
          if (next === 'delivery_app') return;
          onEntry({ method: next, text: next === 'card' ? amountText(share) : '', reference: '' });
        }}
        text={entry.method === 'card' ? amountText(share) : entry.text}
        onText={(text) => onEntry({ ...entry, text })}
        reference={entry.reference}
        onReference={(reference) => onEntry({ ...entry, reference })}
        due={share}
        fixedAmount={entry.method === 'card'}
        message={message}
        onSubmit={onRecord}
        testId="share"
      />
    </section>
  );
}
