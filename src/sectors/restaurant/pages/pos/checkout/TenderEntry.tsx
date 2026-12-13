/**
 * Keying one tender: the method (cash, card, delivery app), the amount — typed, from the keypad or a quick-cash
 * button — and, for a card or an app, the reference. Used by the checkout and by each guest of an even split.
 */
import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import { cn, Field, Input, SegmentedControl } from '@/core/ui';
import { PAYMENT_METHOD_LABELS, quickCashOptions, type PaymentMethod } from '@/sectors/restaurant/data';
import { amountText, pressKey } from './lib';
import { m } from './messages';
import { AmountKeypad, TENDER_ICON } from './parts';

export interface TenderMessage {
  tone: 'bad' | 'info' | 'good';
  text: string;
}

export interface TenderEntryProps {
  methods: readonly PaymentMethod[];
  method: PaymentMethod;
  onMethod: (method: PaymentMethod) => void;
  /** The amount as keyed (rials, up to three decimals). */
  text: string;
  onText: (text: string) => void;
  reference: string;
  onReference: (reference: string) => void;
  /** What is still to pay before this tender: the quick-cash amounts and the "remaining" button. */
  due: Baisa;
  /** The amount cannot be changed (a guest's card share). */
  fixedAmount?: boolean;
  /** Under the amount: why it cannot be applied, or what it leaves. */
  message?: TenderMessage | null;
  /** Enter in the amount field. */
  onSubmit?: () => void;
  disabled?: boolean;
  /** Prefix of the test ids, so two entries on one screen stay apart. */
  testId?: string;
}

const MESSAGE_ICON = { bad: CircleAlert, info: Info, good: CircleCheck } as const;
const MESSAGE_TONE = { bad: 'text-bad', info: 'text-ink-2', good: 'text-good' } as const;

export function TenderEntry({
  methods,
  method,
  onMethod,
  text,
  onText,
  reference,
  onReference,
  due,
  fixedAmount = false,
  message,
  onSubmit,
  disabled = false,
  testId = 'tender',
}: TenderEntryProps) {
  const { tr, amount } = useI18n();
  const cash = method === 'cash';
  const quick = cash ? quickCashOptions(due) : due > 0 ? [due] : [];
  const amountLabel = cash ? m.cashHanded : method === 'card' ? m.cardAmount : m.appAmount;
  const MessageIcon = message ? MESSAGE_ICON[message.tone] : null;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid={`${testId}-entry`}>
      {methods.length > 1 ? (
        <SegmentedControl
          size="touch"
          block
          label={tr(m.paymentMethod)}
          value={method}
          onChange={onMethod}
          options={methods.map((value) => ({ value, label: tr(PAYMENT_METHOD_LABELS[value]), icon: TENDER_ICON[value], testId: `${testId}-method-${value}`, disabled }))}
        />
      ) : null}

      <div className={cn('grid gap-3', !cash && 'sm:grid-cols-2')}>
        <Field label={tr(amountLabel)}>
          <Input
            inputSize="touch"
            ltr
            inputMode="decimal"
            autoComplete="off"
            value={text}
            placeholder={amountText(due > 0 ? due : 0)}
            disabled={disabled || fixedAmount}
            readOnly={fixedAmount}
            onChange={(event) => onText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && onSubmit) {
                event.preventDefault();
                onSubmit();
              }
            }}
            trailing={<span className="text-[15px] font-medium text-ink-2">{tr(common.omr)}</span>}
            className="h-16"
            inputClassName="text-3xl font-bold"
            invalid={message?.tone === 'bad'}
            data-testid={`${testId}-amount`}
          />
        </Field>
        {!cash ? (
          <Field label={tr(method === 'card' ? m.cardReference : m.appReference)} hint={method === 'card' ? tr(m.cardReferenceHint) : undefined}>
            <Input
              inputSize="touch"
              ltr
              autoComplete="off"
              maxLength={40}
              value={reference}
              disabled={disabled}
              onChange={(event) => onReference(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && onSubmit) {
                  event.preventDefault();
                  onSubmit();
                }
              }}
              data-testid={`${testId}-reference`}
            />
          </Field>
        ) : null}
      </div>

      <p className={cn('flex min-h-6 items-start gap-1.5 text-[15px] leading-snug font-medium', message ? MESSAGE_TONE[message.tone] : 'text-ink-2')} aria-live="polite" data-testid={`${testId}-message`}>
        {MessageIcon ? <MessageIcon className="mt-0.5 size-[18px] shrink-0" aria-hidden="true" /> : null}
        <span>{message?.text ?? ''}</span>
      </p>

      {fixedAmount ? null : (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div role="group" aria-label={tr(m.quickCash)} className={cn('grid content-start gap-2', cash ? 'grid-cols-3 sm:grid-cols-2' : 'grid-cols-1')}>
            {quick.map((value, index) => {
              const exact = index === 0;
              const label = cash ? (exact ? tr(m.exact) : null) : tr(m.useRemaining);
              const chosen = text !== '' && text === amountText(value);
              return (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={chosen}
                  onClick={() => onText(amountText(value))}
                  data-autofocus={exact ? '' : undefined}
                  data-testid={`${testId}-quick-${index}`}
                  className={cn(
                    'flex h-14 min-w-0 flex-col items-center justify-center rounded-xl border-2 px-2 leading-tight transition-colors',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    chosen ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink not-disabled:hover:border-line-strong not-disabled:active:bg-sunken',
                  )}
                >
                  {label ? <span className="text-[15px] font-medium text-ink-2">{label}</span> : null}
                  <span className="num text-lg font-semibold">{amount(value)}</span>
                </button>
              );
            })}
          </div>
          <AmountKeypad disabled={disabled} onKey={(key) => onText(pressKey(text, key))} />
        </div>
      )}
    </div>
  );
}
