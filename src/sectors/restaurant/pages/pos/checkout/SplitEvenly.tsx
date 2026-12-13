/**
 * Split a bill evenly: choose the number of guests, see each share (they add up to the total exactly; the first
 * guests carry the extra baisa), and take each guest's share by cash — with that guest's own change — or card.
 * The payments are recorded together, in one `payOrder`, once every guest has paid.
 */
import { useId, useState } from 'react';
import { CircleCheck, CircleDashed, HandCoins, RotateCcw, Undo2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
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
}

export function SplitEvenly({ total, guests, onGuests, shares, collected, onCollect, onReset, active, onActive, mayCollect, mayPay, stale }: SplitEvenlyProps) {
  const { tr, money } = useI18n();
  const labelId = useId();
  const paidCount = collected.filter(Boolean).length;
  const locked = paidCount > 0;
  const activeShare = active !== null ? shares[active] : undefined;

  return (
    <div className="grid gap-x-6 gap-y-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" data-testid="split-evenly">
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
                <li key={index} className={cn('flex min-h-16 items-center gap-3 py-2 ps-3 pe-2', selected && 'bg-accent-soft/60')} data-testid="split-share" data-paid={tender ? '' : undefined}>
                  <span className={cn('num grid size-9 shrink-0 place-items-center rounded-full text-base font-bold', tender ? 'bg-good-soft text-good' : 'bg-sunken text-ink-2')}>{index + 1}</span>
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="block text-[15px] font-semibold text-ink">{tr(m.guestN, { n: index + 1 })}</span>
                    <ShareStatus tender={tender} />
                  </span>
                  <Money value={share} strong tone="none" className="shrink-0 text-base text-ink" />
                  {tender ? (
                    <IconButton icon={Undo2} size="lg" label={tr(m.undoShare, { n: index + 1 })} onClick={() => onCollect(index, null)} className="size-12 shrink-0" data-testid="split-share-undo" />
                  ) : mayCollect ? (
                    <Button
                      size="lg"
                      variant={selected ? 'primary' : 'secondary'}
                      aria-label={tr(m.takeShare, { n: index + 1 })}
                      aria-pressed={selected}
                      onClick={() => onActive(index)}
                      className="h-12 shrink-0 px-3"
                      data-testid="split-share-take"
                    >
                      {tr(m.takeShareShort)}
                    </Button>
                  ) : null}
                </li>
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
          <ShareEntry key={`${active}-${activeShare}`} index={active} share={activeShare} onRecord={(tender) => onCollect(active, tender)} />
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

/** Taking one guest's share: cash with change, or card at the exact share. */
function ShareEntry({ index, share, onRecord }: { index: number; share: Baisa; onRecord: (tender: ShareTender) => void }) {
  const { tr, money } = useI18n();
  const [method, setMethod] = useState<'cash' | 'card'>('cash');
  const [text, setText] = useState('');
  const [reference, setReference] = useState('');

  const reading = method === 'card' ? ({ kind: 'amount', value: share } as const) : readAmount(text);
  const handed = reading.kind === 'amount' ? reading.value : null;
  const enough = handed !== null && handed >= share;

  let message: TenderMessage | null = null;
  if (method === 'cash') {
    if (reading.kind === 'empty') message = { tone: 'info', text: tr(m.keyCash) };
    else if (reading.kind === 'invalid') message = { tone: 'bad', text: tr({ en: 'Enter a valid amount (up to 3 decimals)', ar: 'أدخل مبلغاً صحيحاً (حتى 3 خانات عشرية)' }) };
    else if (!enough) message = { tone: 'bad', text: tr(m.cashBelowShare, { amount: money(share) }) };
    else if (handed > share) message = { tone: 'good', text: `${tr(m.changeDue)}: ${money(handed - share)}` };
    else message = { tone: 'good', text: tr(m.sharePaidCashExact) };
  }

  const record = () => {
    if (!enough || handed === null) return;
    const ref = reference.trim();
    onRecord({ method, share, amount: method === 'card' ? share : handed, ...(method === 'card' && ref ? { reference: ref } : {}) });
  };

  return (
    <section className="flex flex-col gap-3" aria-label={tr(m.guestN, { n: index + 1 })} data-testid="split-share-entry">
      <h3 className="text-lg font-semibold text-ink">{tr(m.shareDue, { n: index + 1, amount: money(share) })}</h3>
      <TenderEntry
        methods={['cash', 'card']}
        method={method}
        onMethod={(next) => {
          if (next === 'delivery_app') return;
          setMethod(next);
          setText(next === 'card' ? amountText(share) : '');
          setReference('');
        }}
        text={method === 'card' ? amountText(share) : text}
        onText={setText}
        reference={reference}
        onReference={setReference}
        due={share}
        fixedAmount={method === 'card'}
        message={message}
        onSubmit={record}
        testId="share"
      />
      <Button size="touch" variant="primary" icon={CircleCheck} block disabled={!enough} onClick={record} data-testid="split-share-record">
        {tr(m.recordShare, { n: index + 1 })}
      </Button>
    </section>
  );
}
