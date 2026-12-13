/**
 * Entering the cash in the drawer — the opening float and the blind count at close — either as one amount or
 * by counting notes and coins with the denomination helper, which totals the count.
 */
import { Eraser, Minus, Plus } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import type { Baisa } from '@/core/types';
import { Button, cn, Field, IconButton, Money, MoneyInput, NumberInput, SegmentedControl } from '@/core/ui';
import {
  DENOMINATIONS,
  MAX_PIECES,
  countedPieces,
  countedTotal,
  denominationSubtotal,
  piecesOf,
  type Denomination,
  type DenominationCounts,
} from '../lib';
import { m } from '../messages';

export type CashEntryMode = 'amount' | 'count';

export interface CashEntryValue {
  mode: CashEntryMode;
  /** Amount typed in `amount` mode. */
  amount: Baisa | null;
  /** Pieces counted in `count` mode. */
  counts: DenominationCounts;
}

export const emptyCashEntry = (mode: CashEntryMode): CashEntryValue => ({ mode, amount: null, counts: {} });

/**
 * The cash the entry stands for: the typed amount, or the total of the count. `null` while nothing is typed or
 * counted — an empty drawer is keyed as an amount of zero, never by leaving the count blank.
 */
export function cashEntryAmount(value: CashEntryValue): Baisa | null {
  if (value.mode === 'amount') return value.amount;
  return countedPieces(value.counts) > 0 ? countedTotal(value.counts) : null;
}

export interface CashEntryProps {
  value: CashEntryValue;
  onChange: (value: CashEntryValue) => void;
  /** Name of the amount: "Opening float", "Counted cash". */
  label: string;
  hint?: string;
  error?: string | null;
  /** Quick amounts offered under the typed amount. */
  quick?: readonly Baisa[];
  /** Test id prefix of the controls. */
  testId?: string;
  className?: string;
}

export function CashEntry({ value, onChange, label, hint, error, quick, testId = 'cash-entry', className }: CashEntryProps) {
  const { tr } = useI18n();
  const total = countedTotal(value.counts);
  const piecesCounted = countedPieces(value.counts);

  const setPieces = (denomination: Denomination, pieces: number) => {
    const next = { ...value.counts };
    const clean = Math.max(0, Math.min(MAX_PIECES, Math.floor(pieces)));
    if (clean > 0) next[denomination.id] = clean;
    else delete next[denomination.id];
    onChange({ ...value, counts: next });
  };

  return (
    <div className={cn('@container flex min-w-0 flex-col gap-4', className)}>
      <SegmentedControl<CashEntryMode>
        label={tr(m.entryMode)}
        size="touch"
        block
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
        options={[
          { value: 'amount', label: tr(m.entryAmount), testId: `${testId}-mode-amount` },
          { value: 'count', label: tr(m.entryCount), testId: `${testId}-mode-count` },
        ]}
      />

      {value.mode === 'amount' ? (
        <div className="flex flex-col gap-3">
          <Field label={label} hint={hint} error={error} required>
            <MoneyInput inputSize="touch" value={value.amount} onChange={(amount) => onChange({ ...value, amount })} name={`${testId}-amount`} />
          </Field>
          {quick && quick.length > 0 ? (
            <div role="group" aria-label={tr(m.quickFloats)} className="grid grid-cols-3 gap-2">
              {quick.map((amount) => (
                <Button
                  key={amount}
                  size="touch"
                  variant={value.amount === amount ? 'outline' : 'secondary'}
                  aria-pressed={value.amount === amount}
                  onClick={() => onChange({ ...value, amount })}
                  className="px-2"
                  data-testid={`${testId}-quick-${amount}`}
                >
                  <Money value={amount} plain tone="none" />
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Two columns only where the entry itself is wide enough (a dialog, a wide panel), whatever the screen. */}
          <div className="grid gap-x-8 gap-y-4 @2xl:grid-cols-2">
            <DenominationGroup title={tr(m.notes)} kind="note" counts={value.counts} onPieces={setPieces} testId={testId} />
            <DenominationGroup title={tr(m.coins)} kind="coin" counts={value.counts} onPieces={setPieces} testId={testId} />
          </div>
          <div
            className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border px-4 py-3', error ? 'border-bad bg-bad-soft' : 'border-line bg-sunken')}
            aria-live="polite"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">
                {label}
                <span className="text-ink-2">{` (${tr(m.countTotal)})`}</span>
              </p>
              <p className="text-[13px] text-ink-2">{error ?? tr(m.piecesCounted, { n: piecesCounted })}</p>
            </div>
            <div className="flex items-center gap-3">
              <span data-testid={`${testId}-total`}>
                <Money value={total} strong className="text-2xl" />
              </span>
              <Button size="lg" variant="ghost" icon={Eraser} disabled={piecesCounted === 0} onClick={() => onChange({ ...value, counts: {} })}>
                {tr(m.clearCount)}
              </Button>
            </div>
          </div>
          {hint ? <p className="text-[13px] text-ink-2">{hint}</p> : null}
        </div>
      )}
    </div>
  );
}

function DenominationGroup({
  title,
  kind,
  counts,
  onPieces,
  testId,
}: {
  title: string;
  kind: Denomination['kind'];
  counts: DenominationCounts;
  onPieces: (denomination: Denomination, pieces: number) => void;
  testId: string;
}) {
  const { tr } = useI18n();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-[13px] font-semibold text-ink-2">{title}</legend>
      <ul className="flex flex-col gap-2">
        {DENOMINATIONS.filter((denomination) => denomination.kind === kind).map((denomination) => {
          const pieces = piecesOf(counts, denomination.id);
          const name = tr(denomination.label);
          const subtotal = denominationSubtotal(denomination, counts);
          return (
            <li key={denomination.id} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-medium text-ink">{name}</p>
                <Money value={subtotal} plain tone="none" className={cn('text-[13px]', subtotal > 0 ? 'text-ink-2' : 'text-ink-3')} />
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <IconButton
                  icon={Minus}
                  variant="secondary"
                  size="lg"
                  className="size-12"
                  label={`${tr(m.pieces, { denomination: name })}: −1`}
                  disabled={pieces <= 0}
                  onClick={() => onPieces(denomination, pieces - 1)}
                />
                <NumberInput
                  inputSize="lg"
                  className="h-12 w-[4.5rem]"
                  min={0}
                  max={MAX_PIECES}
                  value={pieces === 0 ? null : pieces}
                  placeholder="0"
                  onChange={(next) => onPieces(denomination, next ?? 0)}
                  aria-label={tr(m.pieces, { denomination: name })}
                  name={`${testId}-pieces-${denomination.id}`}
                />
                <IconButton
                  icon={Plus}
                  variant="secondary"
                  size="lg"
                  className="size-12"
                  label={`${tr(m.pieces, { denomination: name })}: +1`}
                  disabled={pieces >= MAX_PIECES}
                  onClick={() => onPieces(denomination, pieces + 1)}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
