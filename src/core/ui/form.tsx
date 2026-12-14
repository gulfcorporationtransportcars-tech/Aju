/**
 * Form controls. Every control works on its own and, inside a `<Field>`, picks up
 * its id, description and invalid state from context — no manual ids:
 *
 *   <Field label={tr(m.plate)} error={errors.plate} required>
 *     <Input value={plate} onChange={(e) => setPlate(e.target.value)} />
 *   </Field>
 */
import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { CalendarDays, Check, ChevronDown, CircleAlert, Minus, Plus, Search, X, type LucideIcon } from 'lucide-react';
import { defineMessages, useI18n } from '../i18n';
import { common } from '../i18n/common';
import { formatAmount, parseOMR } from '../money';
import { atOmanTime, toOmanDate } from '../date';
import type { Baisa, ISODate, ISODateTime } from '../types';
import { cn } from './cn';

const m = defineMessages({
  arabic: { en: 'Arabic', ar: 'عربي' },
  english: { en: 'English', ar: 'إنجليزي' },
  decrease: { en: 'Decrease', ar: 'إنقاص' },
  increase: { en: 'Increase', ar: 'زيادة' },
  datePart: { en: 'date', ar: 'التاريخ' },
  datePlaceholder: { en: 'dd/mm/yyyy', ar: 'يوم\u200E/\u200Eشهر\u200E/\u200Eسنة' },
  openCalendar: { en: 'Choose from the calendar', ar: 'اختر من التقويم' },
  timePart: { en: 'time', ar: 'الوقت' },
});

/* --------------------------------- Field --------------------------------- */

interface FieldContextValue {
  controlId: string;
  labelId: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
  /** Called by group controls (radio group, stepper …) that are named with aria-labelledby instead of <label for>. */
  setGroup: (group: boolean) => void;
}

const FieldContext = createContext<FieldContextValue | null>(null);

const isShown = (node: ReactNode) => node != null && node !== false && node !== '';

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  /** Error text; when present the control inside is marked invalid. */
  error?: ReactNode;
  required?: boolean;
  className?: string;
  /** One control per field. */
  children: ReactNode;
  /** Use a specific id for the control instead of a generated one. */
  htmlFor?: string;
}

/** Label + control + hint / error, wired together for assistive technology. */
export function Field({ label, hint, error, required = false, className, children, htmlFor }: FieldProps) {
  const uid = useId();
  const controlId = htmlFor ?? `${uid}control`;
  const labelId = `${uid}label`;
  const hasError = isShown(error);
  const hasHint = isShown(hint);
  const hintId = hasHint ? `${uid}hint` : undefined;
  const errorId = hasError ? `${uid}error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  // A <label for> may only point at a labelable element; group controls opt out and use the label's id.
  const [group, setGroup] = useState(false);
  const context = useMemo<FieldContextValue>(
    () => ({ controlId, labelId, describedBy, invalid: hasError, required, setGroup }),
    [controlId, labelId, describedBy, hasError, required],
  );
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label id={labelId} htmlFor={group ? undefined : controlId} className="text-sm font-medium text-ink touch-ui:text-[15px]">
        {label}
        {required ? (
          <span className="ms-0.5 text-bad" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      <FieldContext.Provider value={context}>{children}</FieldContext.Provider>
      {hasHint ? (
        <p id={hintId} className="text-[13px] text-ink-2 touch-ui:text-[15px]">
          {hint}
        </p>
      ) : null}
      {hasError ? (
        <p id={errorId} className="flex items-start gap-1.5 text-[13px] font-medium text-bad touch-ui:text-[15px]">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{error}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Wiring for a custom control placed inside a `<Field>`: resolves its id, invalid
 * state and description, merged with the props the control was given.
 *
 * Controls that are not a single labelable element (a radio group, a stepper) pass
 * `group: true` and name themselves with `aria-labelledby={labelId}`.
 */
export function useFieldControl(own: { id?: string; invalid?: boolean; describedBy?: string; group?: boolean } = {}): {
  id: string | undefined;
  labelId: string | undefined;
  invalid: boolean;
  describedBy: string | undefined;
  required: true | undefined;
  inField: boolean;
} {
  const field = useContext(FieldContext);
  const setGroup = field?.setGroup;
  const isGroup = Boolean(own.group);
  useEffect(() => {
    if (!isGroup || !setGroup) return;
    setGroup(true);
    return () => setGroup(false);
  }, [isGroup, setGroup]);
  return {
    id: own.id ?? field?.controlId,
    labelId: field?.labelId,
    invalid: Boolean(own.invalid) || Boolean(field?.invalid),
    describedBy: [own.describedBy, field?.describedBy].filter(Boolean).join(' ') || undefined,
    required: field?.required ? true : undefined,
    inField: field !== null,
  };
}

/* ------------------------------ shared styling ---------------------------- */

type ControlSize = 'md' | 'lg' | 'touch';

/** Heights 42 / 48 / 56 px. */
const CONTROL_SIZE: Record<ControlSize, string> = {
  md: 'h-[2.625rem] text-sm',
  lg: 'h-12 text-[15px]',
  touch: 'h-14 text-base',
};

const CONTROL_PAD: Record<ControlSize, string> = { md: 'px-3', lg: 'px-3.5', touch: 'px-4' };

/** A box that wraps an <input> (plus adornments) and shows the focus ring for it. */
function boxClasses(opts: { size: ControlSize; invalid: boolean; disabled?: boolean }): string {
  return cn(
    // A recessed matte field; focus draws a soft gold ring outside its hairline.
    'flex w-full min-w-0 items-center gap-2 rounded-md border bg-field text-ink shadow-field transition-[color,background-color,border-color,box-shadow] duration-150',
    CONTROL_SIZE[opts.size],
    CONTROL_PAD[opts.size],
    opts.invalid
      ? 'border-bad has-[input:focus-visible]:shadow-[var(--shadow-field-value),0_0_0_3px_color-mix(in_srgb,var(--bad)_22%,transparent)]'
      : 'border-line-strong has-[input:focus-visible]:border-(--focus) has-[input:focus-visible]:shadow-[var(--shadow-field-value),0_0_0_3px_rgb(197_165_103/0.18)]',
    opts.disabled ? 'cursor-not-allowed bg-sunken text-ink-3 shadow-none' : !opts.invalid && 'hover:border-ink-3/60',
  );
}

/** The same look for elements that are the control themselves (<textarea>, <select>). */
function selfClasses(opts: { invalid: boolean }): string {
  return cn(
    'w-full min-w-0 rounded-md border bg-field text-ink shadow-field transition-[color,background-color,border-color,box-shadow] duration-150',
    'focus-visible:outline-none',
    'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-3 disabled:shadow-none',
    opts.invalid
      ? 'border-bad focus-visible:shadow-[var(--shadow-field-value),0_0_0_3px_color-mix(in_srgb,var(--bad)_22%,transparent)]'
      : 'border-line-strong not-disabled:hover:border-ink-3/60 focus-visible:border-(--focus) focus-visible:shadow-[var(--shadow-field-value),0_0_0_3px_rgb(197_165_103/0.18)]',
  );
}

const INNER_INPUT = 'h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3 disabled:cursor-not-allowed';

/**
 * Size of a button that sits inside a control box (clear, show options): 24 / 32 / 48 px.
 * The touch size is a full 48px target; the negative margin keeps the box padding even.
 */
export const ADORNMENT_BUTTON: Record<ControlSize, string> = {
  md: '-me-1 size-6',
  lg: '-me-1 size-8',
  touch: '-me-3 size-12',
};

/** Clicking the padding or an adornment of a box focuses its input. */
function focusInnerInput(event: MouseEvent<HTMLDivElement>) {
  const target = event.target as HTMLElement;
  if (target.closest('input, button, a, select, textarea')) return;
  const input = event.currentTarget.querySelector('input');
  if (input && !input.disabled) {
    event.preventDefault();
    input.focus();
  }
}

/* ---------------------------------- Input --------------------------------- */

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  invalid?: boolean;
  /** Adornment before the text (icon, prefix). */
  leading?: ReactNode;
  /** Adornment after the text (unit, button). */
  trailing?: ReactNode;
  /** `md` 36px (default), `lg` 44px, `touch` 56px. */
  inputSize?: ControlSize;
  /** Classes for the inner <input>; `className` styles the bordered box. */
  inputClassName?: string;
  /**
   * Left-to-right content in either language — plates, document numbers, codes, phone
   * numbers. The text reads LTR with tabular digits and still sits at the inline start.
   */
  ltr?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid, leading, trailing, inputSize = 'md', className, inputClassName, ltr = false, id, disabled, 'aria-describedby': describedBy, ...rest },
  ref,
) {
  const { isRTL } = useI18n();
  const control = useFieldControl({ id, invalid, describedBy });
  return (
    <div className={cn(boxClasses({ size: inputSize, invalid: control.invalid, disabled }), className)} onMouseDown={focusInnerInput}>
      {isShown(leading) ? <span className="flex shrink-0 items-center text-ink-3">{leading}</span> : null}
      <input
        ref={ref}
        aria-required={control.required}
        dir={ltr ? 'ltr' : undefined}
        {...rest}
        id={control.id}
        disabled={disabled}
        aria-invalid={control.invalid || undefined}
        aria-describedby={control.describedBy}
        className={cn(INNER_INPUT, ltr && 'num', ltr && (isRTL ? 'text-end' : 'text-start'), inputClassName)}
      />
      {isShown(trailing) ? <span className="flex shrink-0 items-center text-ink-3">{trailing}</span> : null}
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className, id, rows = 3, 'aria-describedby': describedBy, ...rest },
  ref,
) {
  const control = useFieldControl({ id, invalid, describedBy });
  return (
    <textarea
      ref={ref}
      rows={rows}
      aria-required={control.required}
      {...rest}
      id={control.id}
      aria-invalid={control.invalid || undefined}
      aria-describedby={control.describedBy}
      className={cn(selfClasses({ invalid: control.invalid }), 'block min-h-18 resize-y px-3 py-2 text-sm placeholder:text-ink-3', className)}
    />
  );
});

/* --------------------------------- Select --------------------------------- */

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  /** Shown while `value` is `''`. */
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  inputSize?: ControlSize;
  name?: string;
}

/** Styled native `<select>` — keyboard, screen-reader and mobile pickers come for free. */
export function Select({ value, onChange, options, placeholder, disabled, invalid, id, className, 'aria-label': ariaLabel, inputSize = 'md', name }: SelectProps) {
  const control = useFieldControl({ id, invalid });
  const hasEmptyOption = options.some((option) => option.value === '');
  return (
    <div className={cn('relative w-full min-w-0', className)}>
      <select
        id={control.id}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={control.invalid || undefined}
        aria-describedby={control.describedBy}
        aria-required={control.required}
        className={cn(
          selfClasses({ invalid: control.invalid }),
          'block cursor-pointer appearance-none truncate ps-3 pe-9',
          CONTROL_SIZE[inputSize],
          value === '' && !hasEmptyOption && 'text-ink-3',
        )}
      >
        {hasEmptyOption ? null : (
          <option value="" disabled hidden>
            {placeholder ?? ''}
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled} className="bg-surface text-ink">
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute inset-y-0 end-2.5 my-auto size-4 text-ink-3" aria-hidden="true" />
    </div>
  );
}

/* --------------------------- Checkbox and Switch -------------------------- */

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
  className?: string;
}

export type SwitchProps = CheckboxProps;

export function Checkbox({ checked, onChange, label, disabled = false, className }: CheckboxProps) {
  const control = useFieldControl({ group: true });
  return (
    <label className={cn('inline-flex min-w-0 items-start gap-2.5 text-sm', disabled ? 'cursor-not-allowed text-ink-3' : 'cursor-pointer text-ink', className)}>
      <span className="relative mt-px inline-grid size-[18px] shrink-0 place-items-center">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={control.invalid || undefined}
          aria-describedby={control.describedBy}
          className={cn(
            'peer size-full cursor-[inherit] appearance-none rounded-[5px] border border-ink-3 bg-surface transition-[color,background-color,border-color]',
            'checked:border-accent checked:bg-accent disabled:border-line-strong disabled:bg-sunken disabled:checked:bg-ink-3',
          )}
        />
        <Check className="pointer-events-none absolute size-3.5 text-accent-fg opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
      </span>
      <span className="min-w-0 leading-5">{label}</span>
    </label>
  );
}

/* -------------------------------- RadioGroup ------------------------------- */

export interface RadioOption<T extends string = string> {
  value: T;
  label: ReactNode;
  /** A second, quieter line under the label. */
  hint?: ReactNode;
  disabled?: boolean;
  /** Rendered as `data-testid` on the option. */
  testId?: string;
}

export interface RadioGroupProps<T extends string = string> {
  value: T | null;
  onChange: (value: T) => void;
  options: readonly RadioOption<T>[];
  /** Name the group when it is not inside a `Field` (which labels it). */
  'aria-label'?: string;
  /** `row` lays short options side by side (they wrap); default is a column of full-width rows. */
  direction?: 'column' | 'row';
  disabled?: boolean;
  className?: string;
}

/**
 * One choice out of a few that deserve to be read in full (a status with its consequence, a payment
 * method). For two to four short words use `SegmentedControl`; for a long list use `Select` or `Combobox`.
 * Arrow keys move the choice, as with any radio group.
 */
export function RadioGroup<T extends string = string>({
  value,
  onChange,
  options,
  'aria-label': ariaLabel,
  direction = 'column',
  disabled = false,
  className,
}: RadioGroupProps<T>) {
  const control = useFieldControl({ group: true });
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : control.labelId}
      aria-describedby={control.describedBy}
      aria-invalid={control.invalid || undefined}
      className={cn(direction === 'row' ? 'flex flex-wrap gap-2' : 'grid gap-2', className)}
    >
      {options.map((option) => {
        const off = disabled || option.disabled === true;
        return (
          <label
            key={option.value}
            data-testid={option.testId}
            className={cn(
              'flex min-w-0 items-start gap-2.5 rounded-md border border-line bg-surface px-3 py-2.5 text-sm transition-[background-color,border-color]',
              'has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
              off ? 'cursor-not-allowed text-ink-3' : 'cursor-pointer text-ink not-has-[:checked]:hover:border-line-strong',
            )}
          >
            <span className="relative mt-px inline-grid size-[18px] shrink-0 place-items-center">
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={value === option.value}
                disabled={off}
                onChange={() => onChange(option.value)}
                className={cn(
                  'peer size-full cursor-[inherit] appearance-none rounded-full border border-ink-3 bg-surface outline-none transition-[border-color]',
                  'checked:border-accent disabled:border-line-strong disabled:bg-sunken',
                )}
              />
              <span className="pointer-events-none absolute size-2.5 rounded-full bg-accent opacity-0 peer-checked:opacity-100 peer-disabled:bg-ink-3" aria-hidden="true" />
            </span>
            <span className="min-w-0 leading-5">
              <span className="block font-medium">{option.label}</span>
              {isShown(option.hint) ? <span className="mt-0.5 block text-[13px] font-normal text-ink-2">{option.hint}</span> : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** On / off setting that applies immediately. The thumb travels towards the inline end when on. */
export function Switch({ checked, onChange, label, disabled = false, className }: SwitchProps) {
  const control = useFieldControl({ group: true });
  return (
    <label className={cn('inline-flex min-w-0 items-center gap-3 text-sm', disabled ? 'cursor-not-allowed text-ink-3' : 'cursor-pointer text-ink', className)}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={control.describedBy}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn('relative h-6 w-10 shrink-0 rounded-full transition-[color,background-color,border-color] disabled:opacity-50', checked ? 'bg-accent' : 'bg-ink-3')}
      >
        <span
          className={cn(
            'absolute top-0.5 size-5 rounded-full transition-[inset-inline-start] duration-150',
            checked ? 'start-[18px] bg-accent-fg' : 'start-0.5 bg-surface',
          )}
        />
      </button>
      <span className="min-w-0 leading-5">{label}</span>
    </label>
  );
}

/* ---------------------------- SegmentedControl ---------------------------- */

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** Rendered as `data-testid` on the option. */
  testId?: string;
  /** Shown but not selectable (say why nearby, e.g. "Credit needs a credit account"). Arrow keys skip it. */
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  /** Accessible name of the group. */
  label: string;
  /** Heights 32 / 36 / 56 px. */
  size?: 'sm' | 'md' | 'touch';
  /** Full width, segments share the space equally. */
  block?: boolean;
  className?: string;
}

const SEGMENT_GROUP = { sm: 'h-8 text-[13px]', md: 'h-[2.625rem] text-sm', touch: 'h-14 text-base' } as const;
/**
 * Side padding of a segment (10 / 12 / 20 px) is 2px of real padding plus two spacers that
 * give way before the label does: on a narrow screen the segments close up instead of
 * cutting their words short. Only when the spacers are gone does the label truncate.
 * (The shrink factor is that large so the label's own share stays below a layout unit;
 * any measurable shrink would already draw an ellipsis.)
 */
const SEGMENT_SPACER = "px-0.5 before:shrink-[1000000] before:content-[''] after:shrink-[1000000] after:content-['']";
const SEGMENT_ITEM = {
  sm: 'before:w-2 after:w-2',
  md: 'before:w-2.5 after:w-2.5',
  touch: 'before:w-[18px] after:w-[18px]',
} as const;

/** A small set of mutually exclusive choices (2–5). Radio-group semantics; arrow keys move the selection. */
export function SegmentedControl<T extends string>({ value, onChange, options, label, size = 'md', block = false, className }: SegmentedControlProps<T>) {
  const { isRTL } = useI18n();
  const control = useFieldControl({ group: true });
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const firstEnabled = Math.max(0, options.findIndex((option) => !option.disabled));
  const tabbableIndex = selectedIndex >= 0 && !options[selectedIndex]?.disabled ? selectedIndex : firstEnabled;

  const select = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    items.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabled = options.map((option, at) => (option.disabled ? -1 : at)).filter((at) => at >= 0);
    const last = enabled[enabled.length - 1] ?? index;
    const step = (delta: number) => {
      // Next enabled option in that direction, wrapping round.
      for (let move = 1; move <= options.length; move++) {
        const at = (index + delta * move + options.length * move) % options.length;
        if (!options[at]?.disabled) return select(at);
      }
    };
    switch (event.key) {
      case 'ArrowRight':
        step(isRTL ? -1 : 1);
        break;
      case 'ArrowLeft':
        step(isRTL ? 1 : -1);
        break;
      case 'ArrowDown':
        step(1);
        break;
      case 'ArrowUp':
        step(-1);
        break;
      case 'Home':
        select(enabled[0] ?? index);
        break;
      case 'End':
        select(last);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div
      role="radiogroup"
      aria-label={control.labelId ? undefined : label}
      aria-labelledby={control.labelId}
      aria-describedby={control.describedBy}
      aria-invalid={control.invalid || undefined}
      aria-required={control.required}
      className={cn('max-w-full rounded-md border border-line bg-sunken p-[3px]', block ? 'flex w-full' : 'inline-flex self-start', SEGMENT_GROUP[size], className)}
    >
      {options.map((option, index) => {
        const selected = index === selectedIndex;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            ref={(element) => {
              items.current[index] = element;
            }}
            type="button"
            role="radio"
            data-testid={option.testId}
            aria-checked={selected}
            disabled={option.disabled}
            tabIndex={index === tabbableIndex ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              'inline-flex h-full min-w-0 items-center justify-center rounded-[5px] border font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow] duration-200 ease-lux',
              'disabled:cursor-not-allowed disabled:text-ink-3 disabled:opacity-60',
              SEGMENT_SPACER,
              SEGMENT_ITEM[size],
              block && 'flex-1',
              selected ? 'border-line bg-chip text-ink shadow-raised' : 'border-transparent text-ink-2 enabled:hover:text-ink',
            )}
          >
            {Icon ? <Icon className={cn('me-1.5 shrink-0', size === 'touch' ? 'size-5' : 'size-4')} aria-hidden="true" /> : null}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------- NumberInput / MoneyInput ----------------------- */

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Latin digits for Arabic-Indic (٠-٩) and Persian / Urdu (۰-۹) ones, a plain hyphen for
 * the typographic minus, and no invisible direction marks — what a keyboard set to
 * Arabic or Urdu types, and what comes along when a number is pasted from a document.
 */
export function toPlainNumberText(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\u2212/g, '-');
}

/** Parse typed text (`"1,250.5"`, `"١٢٫٥"`) to a number; `null` when it is not one. */
function parseNumberText(text: string, opts: { decimalComma?: boolean } = {}): number | null {
  let plain = toPlainNumberText(text).trim().replace(/٫/g, '.');
  // In a field that takes decimals, "7,5" (one comma, one or two digits after it, no point) is a decimal
  // comma as many keyboards type it, not a thousands separator: 7.5, never 75.
  if (opts.decimalComma && !plain.includes('.') && /^-?\d+,\d{1,2}$/.test(plain)) plain = plain.replace(',', '.');
  const s = plain.replace(/[٬,\s]/g, '');
  if (!/^-?\d*\.?\d*$/.test(s) || !/\d/.test(s)) return null;
  const value = Number(s);
  return Number.isFinite(value) ? value : null;
}

/** The currency label that is copied along with an amount: `OMR 12.500`, `RO 12.500`, `12.500 ر.ع.` */
const CURRENCY_LABEL = /\b(?:OMR|R\.?O\b\.?)|ر\.?\s?ع\.?|ريال(?:\s+عماني)?/gi;

/** `parseOMR` for free typing: also takes Persian / Urdu digits and an amount pasted with its currency label. */
function parseMoneyText(text: string): Baisa | null {
  return parseOMR(toPlainNumberText(text).replace(CURRENCY_LABEL, ' '));
}

const decimalsOfStep = (step: number): number => {
  const text = String(step);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
};

const clamp = (value: number, min: number | undefined, max: number | undefined): number => {
  let result = value;
  if (min !== undefined && result < min) result = min;
  if (max !== undefined && result > max) result = max;
  return result;
};

/**
 * Text ⇄ value plumbing shared by NumberInput and MoneyInput. The user types freely
 * into a draft; the caller only ever receives a valid, in-range value or `null`.
 * The draft is re-formatted on blur and whenever the value changes from outside.
 */
function useNumericDraft(opts: {
  value: number | null;
  onChange: (value: number | null) => void;
  parse: (text: string) => number | null;
  format: (value: number) => string;
  fit: (value: number) => number;
  onUnreadableChange?: (unreadable: boolean) => void;
}) {
  const { value, onChange, parse, format, fit } = opts;
  const [draft, setDraft] = useState(() => (value === null ? '' : format(value)));
  const [unparseable, setUnparseable] = useState(false);
  const emitted = useRef(value);
  const reportUnreadable = useRef(opts.onUnreadableChange);
  const reported = useRef(false);

  useEffect(() => {
    reportUnreadable.current = opts.onUnreadableChange;
  });
  useEffect(() => {
    if (reported.current === unparseable) return;
    reported.current = unparseable;
    reportUnreadable.current?.(unparseable);
  }, [unparseable]);

  useEffect(() => {
    if (value === emitted.current) return;
    // Changed by the parent (reset, prefill, recalculation) rather than by typing.
    emitted.current = value;
    setDraft(value === null ? '' : format(value));
    setUnparseable(false);
    // Only a new value re-formats the draft; `format` itself is stable in meaning.
  }, [value]);

  // Every keystroke is reported, even one that seems to repeat the current value: the parent may
  // have changed the value a moment ago (a "Clear" button) without this field having re-rendered yet,
  // so `value` here can be stale and skipping the call would silently drop what was typed.
  const emit = (next: number | null) => {
    emitted.current = next;
    onChange(next);
  };

  const type = (text: string) => {
    setDraft(text);
    if (text.trim() === '') {
      setUnparseable(false);
      emit(null);
      return;
    }
    const parsed = parse(text);
    setUnparseable(parsed === null);
    emit(parsed === null ? null : fit(parsed));
  };

  const commit = () => {
    const parsed = draft.trim() === '' ? null : parse(draft);
    if (parsed !== null) setDraft(format(fit(parsed)));
  };

  const set = (next: number) => {
    const fitted = fit(next);
    setDraft(format(fitted));
    setUnparseable(false);
    emit(fitted);
  };

  return { draft, unparseable, type, commit, set, current: () => (draft.trim() === '' ? null : parse(draft)) };
}

export interface NumberInputProps {
  value: number | null;
  /** Receives a number already rounded to `decimals` and clamped to `min`..`max`, or `null` when empty / not a number. */
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  /** Arrow-key increment. Default 1. */
  step?: number;
  /** Decimal places kept. Defaults to the decimals of `step` (0 for whole numbers). */
  decimals?: number;
  /** Unit shown after the number (km, kg, %). */
  suffix?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  inputSize?: ControlSize;
  autoFocus?: boolean;
  name?: string;
}

/** Quantities, odometer readings, percentages. Typing is free; the value is clamped and rounded. */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  decimals,
  suffix,
  placeholder,
  disabled,
  invalid,
  id,
  className,
  'aria-label': ariaLabel,
  inputSize = 'md',
  autoFocus,
  name,
}: NumberInputProps) {
  const places = Math.max(0, decimals ?? decimalsOfStep(step));
  const fit = (n: number) => clamp(Number(n.toFixed(places)), min, max);
  const numeric = useNumericDraft({
    value,
    onChange,
    parse: (text) => parseNumberText(text, { decimalComma: places > 0 }),
    format: (n) => String(Number(n.toFixed(places))),
    fit,
  });

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter submits a form without a blur: show the rounded, clamped number that is being submitted.
    if (event.key === 'Enter') numeric.commit();
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const current = numeric.current();
    numeric.set(current === null ? (min ?? 0) : current + (event.key === 'ArrowUp' ? step : -step));
  };

  return (
    <Input
      type="text"
      inputMode={places > 0 ? 'decimal' : 'numeric'}
      autoComplete="off"
      ltr
      id={id}
      name={name}
      value={numeric.draft}
      onChange={(event) => numeric.type(event.target.value)}
      onBlur={numeric.commit}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      disabled={disabled}
      invalid={invalid || numeric.unparseable}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      inputSize={inputSize}
      className={className}
      trailing={isShown(suffix) ? <span className="text-[0.93em] text-ink-2">{suffix}</span> : undefined}
    />
  );
}

export interface MoneyInputProps {
  /** Integer baisa, or `null` when empty / not a valid amount. */
  value: Baisa | null;
  onChange: (value: Baisa | null) => void;
  /**
   * Tells an empty field from text that is not an amount: both give `null` to `onChange`, and this is
   * called with `true` while the text cannot be read (the field is already marked invalid), `false` again
   * once it can. Use it to keep a form from saving "abc" as "no amount".
   */
  onUnreadableChange?: (unreadable: boolean) => void;
  /** Lowest accepted amount in baisa. Default 0 — pass a negative `min` to allow credits. */
  min?: Baisa;
  max?: Baisa;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  inputSize?: ControlSize;
  autoFocus?: boolean;
  name?: string;
}

/**
 * Omani Rial amount. Free typing (Latin, Arabic or Persian / Urdu digits, with or without
 * the currency label), parsed with `parseOMR`, re-formatted to exactly 3 decimals on blur
 * and on Enter. The caller always receives integer baisa.
 * Laid out left-to-right like every amount: `OMR 12.500` / `12.500 ر.ع.`
 */
export function MoneyInput({
  value,
  onChange,
  min = 0,
  max,
  placeholder = '0.000',
  disabled,
  invalid,
  id,
  className,
  'aria-label': ariaLabel,
  inputSize = 'md',
  autoFocus,
  name,
  onUnreadableChange,
}: MoneyInputProps) {
  const { tr, isRTL } = useI18n();
  const unitId = useId();
  const control = useFieldControl({ id, invalid });
  const numeric = useNumericDraft({
    value,
    onChange,
    parse: parseMoneyText,
    format: (n) => formatAmount(n),
    fit: (n) => clamp(n, min, max),
    onUnreadableChange,
  });
  const bad = control.invalid || numeric.unparseable;
  const unit = (
    <bdi id={unitId} className="shrink-0 text-[0.93em] text-ink-2">
      {tr(common.omr)}
    </bdi>
  );
  return (
    <div dir="ltr" className={cn(boxClasses({ size: inputSize, invalid: bad, disabled }), className)} onMouseDown={focusInnerInput}>
      {isRTL ? null : unit}
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        id={control.id}
        name={name}
        value={numeric.draft}
        onChange={(event) => numeric.type(event.target.value)}
        onBlur={numeric.commit}
        onKeyDown={(event) => {
          // Enter submits a form without a blur: show the amount that is being submitted.
          if (event.key === 'Enter') numeric.commit();
        }}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        aria-invalid={bad || undefined}
        aria-required={control.required}
        aria-describedby={[unitId, control.describedBy].filter(Boolean).join(' ')}
        className={cn(INNER_INPUT, 'num', isRTL ? 'text-end' : 'text-start')}
      />
      {isRTL ? unit : null}
    </div>
  );
}

/* ----------------------------- Date and search ---------------------------- */

export interface DateInputProps {
  value: ISODate | '';
  onChange: (value: ISODate | '') => void;
  min?: ISODate;
  max?: ISODate;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  inputSize?: ControlSize;
  name?: string;
}

/** `"2026-12-13"` → `"13/12/2026"`: day, month, year, the order used in Oman, in both languages. */
export function formatDayMonthYear(value: ISODate | ''): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

/**
 * A typed date to `YYYY-MM-DD`, or `null` when it is not a real date. Day first, as written in Oman:
 * `13/12/2026`, `13-12-2026`, `13.12.26`, `13122026`, Arabic-Indic digits; an ISO `2026-12-13` too.
 */
export function parseDateText(text: string): ISODate | null {
  const plain = toPlainNumberText(text).trim();
  let year: number;
  let month: number;
  let day: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(plain);
  const dmy = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/.exec(plain);
  const packed = /^(\d{2})(\d{2})(\d{4})$/.exec(plain);
  if (iso) [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [day, month, year] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else if (packed) [day, month, year] = [Number(packed[1]), Number(packed[2]), Number(packed[3])];
  else return null;
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Date field written day / month / year in both languages (browsers' own date fields follow the
 * browser's language, so an English browser would show month / day / year). Typed, with Arabic-Indic
 * digits accepted, or picked from the browser's calendar with the button at the end. The value is
 * an Oman-local `YYYY-MM-DD` string, or `''`; a date outside `min`..`max` is marked invalid.
 */
export function DateInput({ value, onChange, min, max, disabled, invalid, id, className, 'aria-label': ariaLabel, inputSize = 'md', name }: DateInputProps) {
  const { tr } = useI18n();
  const picker = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => formatDayMonthYear(value));
  const [unreadable, setUnreadable] = useState(false);
  const emitted = useRef(value);
  useEffect(() => {
    if (value === emitted.current) return;
    // Changed by the parent (reset, prefill) rather than by typing.
    emitted.current = value;
    setDraft(formatDayMonthYear(value));
    setUnreadable(false);
  }, [value]);
  // Reported even when it seems unchanged: `value` can be stale (see the number field).
  const emit = (next: ISODate | '') => {
    emitted.current = next;
    onChange(next);
  };
  const type = (text: string) => {
    setDraft(text);
    if (text.trim() === '') {
      setUnreadable(false);
      emit('');
      return;
    }
    const parsed = parseDateText(text);
    setUnreadable(parsed === null);
    emit(parsed ?? '');
  };
  const pick = (next: string) => {
    setDraft(formatDayMonthYear(next));
    setUnreadable(false);
    emit(next);
  };
  const openCalendar = () => {
    const element = picker.current;
    if (!element || disabled) return;
    try {
      element.showPicker();
    } catch {
      element.focus();
      element.click();
    }
  };
  const outOfRange = value !== '' && ((min !== undefined && value < min) || (max !== undefined && value > max));
  return (
    <Input
      id={id}
      name={name}
      value={draft}
      onChange={(event) => type(event.target.value)}
      onBlur={() => {
        const parsed = parseDateText(draft);
        if (parsed) setDraft(formatDayMonthYear(parsed));
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' && event.altKey) {
          event.preventDefault();
          openCalendar();
        }
      }}
      inputMode="numeric"
      autoComplete="off"
      placeholder={tr(m.datePlaceholder)}
      ltr
      maxLength={10}
      disabled={disabled}
      invalid={invalid || unreadable || outOfRange}
      aria-label={ariaLabel}
      inputSize={inputSize}
      className={className}
      inputClassName="tabular"
      trailing={
        <span className="relative -me-1.5 inline-flex">
          <button
            type="button"
            onClick={openCalendar}
            disabled={disabled}
            aria-label={tr(m.openCalendar)}
            title={tr(m.openCalendar)}
            className="grid size-7 place-items-center rounded text-ink-2 hover:bg-sunken hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 touch-ui:size-11"
          >
            <CalendarDays className="size-4 touch-ui:size-5" aria-hidden="true" />
          </button>
          {/* The browser's calendar, opened by the button; it never takes focus or space of its own. */}
          <input
            ref={picker}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            value={value}
            min={min}
            max={max}
            disabled={disabled}
            onChange={(event) => pick(event.target.value)}
            className="pointer-events-none absolute end-0 bottom-0 size-px opacity-0"
          />
        </span>
      }
    />
  );
}

/* --------------------------------- Slider --------------------------------- */

export interface SliderProps {
  value: number;
  onChange: (value: number) => void;
  /** Default 0. */
  min?: number;
  /** Default 100. */
  max?: number;
  /** Default 1. */
  step?: number;
  disabled?: boolean;
  /** Accessible name when the slider is not inside a `Field`. */
  'aria-label'?: string;
  /** What a screen reader says for the value, e.g. "65%" (default: the number). */
  valueText?: (value: number) => string;
  className?: string;
}

/**
 * A range, such as percent complete, set by dragging or with the arrow keys. Pair it with a
 * `NumberInput` when an exact figure matters. It fills from the inline start (right in Arabic);
 * the hit area is 44px tall so a finger can take it.
 */
export function Slider({ value, onChange, min = 0, max = 100, step = 1, disabled, 'aria-label': ariaLabel, valueText, className }: SliderProps) {
  const control = useFieldControl({});
  const clamped = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  return (
    <input
      type="range"
      id={control.id}
      min={min}
      max={max}
      step={step}
      value={clamped}
      disabled={disabled}
      aria-label={control.inField ? undefined : ariaLabel}
      aria-describedby={control.describedBy}
      aria-valuetext={valueText ? valueText(clamped) : undefined}
      onChange={(event) => onChange(Number(event.target.value))}
      className={cn(
        // The browser's own range control, in the accent colour: it fills from the inline start in both directions.
        'h-11 w-full min-w-24 cursor-pointer accent-(--accent) disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    />
  );
}

/* ------------------------- TimeInput / DateTimeInput ---------------------- */

/** `"7:5"`, `"0705"`, `"٠٧:٠٥"`, `"7.05"` → `"07:05"`; `null` when it is not a time of day. */
export function parseTimeText(text: string): string | null {
  const plain = toPlainNumberText(text).trim().replace(/[.\s]/g, ':');
  if (plain === '') return null;
  const match = /^(\d{1,2}):?(\d{2})$/.exec(plain) ?? /^(\d{1,2})$/.exec(plain);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = match[2] === undefined ? 0 : Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export interface TimeInputProps {
  /** `"HH:MM"` on the 24-hour clock, or `''` when empty. */
  value: string;
  /** Receives `"HH:MM"`, or `''` while the field is empty or does not hold a time yet. */
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  inputSize?: ControlSize;
  name?: string;
}

/**
 * Time of day on the 24-hour clock, typed (`1430`, `14:30`, Arabic-Indic digits too) and tidied
 * to `14:30` on blur. Browsers' own time fields switch to a 12-hour clock in some locales.
 */
export function TimeInput({ value, onChange, disabled, invalid, id, className, 'aria-label': ariaLabel, inputSize = 'md', name }: TimeInputProps) {
  const [draft, setDraft] = useState(value);
  const [unreadable, setUnreadable] = useState(false);
  const emitted = useRef(value);
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    setDraft(value);
    setUnreadable(false);
  }, [value]);
  const type = (text: string) => {
    setDraft(text);
    const parsed = text.trim() === '' ? '' : parseTimeText(text);
    setUnreadable(parsed === null);
    const next = parsed ?? '';
    if (next !== emitted.current) {
      emitted.current = next;
      onChange(next);
    }
  };
  return (
    <Input
      id={id}
      name={name}
      value={draft}
      onChange={(event) => type(event.target.value)}
      onBlur={() => {
        const parsed = parseTimeText(draft);
        if (parsed) setDraft(parsed);
      }}
      inputMode="numeric"
      autoComplete="off"
      placeholder="00:00"
      ltr
      maxLength={5}
      disabled={disabled}
      invalid={invalid || unreadable}
      aria-label={ariaLabel}
      inputSize={inputSize}
      className={cn('w-28', className)}
      inputClassName="tabular"
    />
  );
}

export interface DateTimeInputProps {
  /** An instant (`toISOString()`), or `''` when empty. Shown and entered in Oman time. */
  value: ISODateTime | '';
  onChange: (value: ISODateTime | '') => void;
  min?: ISODate;
  max?: ISODate;
  disabled?: boolean;
  invalid?: boolean;
  /** Names the two parts for assistive technology: "<label> — date", "<label> — time". */
  label: string;
  className?: string;
  inputSize?: ControlSize;
}

/** Date and 24-hour time side by side, in Oman time, giving one instant (pickup, promised delivery, proof of delivery). */
export function DateTimeInput({ value, onChange, min, max, disabled, invalid, label, className, inputSize = 'md' }: DateTimeInputProps) {
  const { tr } = useI18n();
  // A group inside a Field: the Field's label names the pair, and each part gets an id of its own.
  const control = useFieldControl({ group: true });
  const partId = useId();
  const [date, setDate] = useState<ISODate | ''>(value ? toOmanDate(value) : '');
  const [time, setTime] = useState(value ? omanClock(value) : '');
  const emitted = useRef(value);
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    setDate(value ? toOmanDate(value) : '');
    setTime(value ? omanClock(value) : '');
  }, [value]);
  const emit = (nextDate: ISODate | '', nextTime: string) => {
    const [hour, minute] = nextTime.split(':').map(Number);
    const next = nextDate && nextTime ? atOmanTime(nextDate, hour ?? 0, minute ?? 0) : '';
    if (next !== emitted.current) {
      emitted.current = next;
      onChange(next);
    }
  };
  return (
    <div
      role="group"
      aria-labelledby={control.labelId}
      aria-label={control.labelId ? undefined : label}
      aria-describedby={control.describedBy}
      className={cn('flex flex-wrap items-center gap-2', className)}
    >
      <DateInput
        id={`${partId}-date`}
        value={date}
        min={min}
        max={max}
        disabled={disabled}
        invalid={invalid || control.invalid}
        inputSize={inputSize}
        aria-label={`${label} — ${tr(m.datePart)}`}
        className="w-auto min-w-40 flex-1"
        onChange={(next) => {
          setDate(next);
          emit(next, time);
        }}
      />
      <TimeInput
        id={`${partId}-time`}
        value={time}
        disabled={disabled}
        invalid={invalid || control.invalid}
        inputSize={inputSize}
        aria-label={`${label} — ${tr(m.timePart)}`}
        onChange={(next) => {
          setTime(next);
          emit(date, next);
        }}
      />
    </div>
  );
}

/** `"HH:MM"` of an instant in Oman. */
function omanClock(instant: ISODateTime): string {
  const minutes = Math.floor((Date.parse(instant) + 4 * 3_600_000) / 60_000) % 1440;
  const safe = (minutes + 1440) % 1440;
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  autoFocus?: boolean;
  inputSize?: ControlSize;
  id?: string;
}

/** Search box with a clear button. Escape clears the text. */
export function SearchInput({ value, onChange, placeholder, className, 'aria-label': ariaLabel, autoFocus, inputSize = 'md', id }: SearchInputProps) {
  const { tr } = useI18n();
  const { inField } = useFieldControl();
  const input = useRef<HTMLInputElement>(null);
  const hint = placeholder ?? tr(common.search);
  const clear = () => {
    onChange('');
    input.current?.focus();
  };
  return (
    <Input
      ref={input}
      type="text"
      role="searchbox"
      inputMode="search"
      enterKeyHint="search"
      autoComplete="off"
      spellCheck={false}
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && value !== '') {
          event.preventDefault();
          event.stopPropagation();
          onChange('');
        }
      }}
      placeholder={hint}
      aria-label={ariaLabel ?? (inField ? undefined : hint)}
      autoFocus={autoFocus}
      inputSize={inputSize}
      className={className}
      leading={<Search className={inputSize === 'md' ? 'size-4' : 'size-5'} aria-hidden="true" />}
      trailing={
        value !== '' ? (
          <button
            type="button"
            onClick={clear}
            aria-label={tr(common.clear)}
            title={tr(common.clear)}
            className={cn(
              'grid shrink-0 place-items-center rounded-md text-ink-3 transition-[color,background-color,border-color] hover:bg-sunken hover:text-ink',
              ADORNMENT_BUTTON[inputSize],
            )}
          >
            <X className={inputSize === 'md' ? 'size-4' : 'size-5'} aria-hidden="true" />
          </button>
        ) : undefined
      }
    />
  );
}

/* ------------------------------ BilingualInput ---------------------------- */

export interface BilingualValue {
  ar: string;
  en: string;
}

export interface BilingualInputProps {
  /** Base label; each input is labelled "<label> (Arabic)" / "<label> (English)". */
  label: string;
  value: BilingualValue;
  onChange: (value: BilingualValue) => void;
  /**
   * `true` marks both languages as required. `'either'` marks only the input of the current interface
   * language, for records whose store accepts one language and mirrors it into the other.
   */
  required?: boolean | 'either';
  /** Two textareas instead of two single-line inputs. */
  multiline?: boolean;
  error?: ReactNode;
  hint?: ReactNode;
  className?: string;
  disabled?: boolean;
}

/**
 * Collects a bilingual data field (`name_ar` / `name_en`) as two labelled inputs,
 * side by side from `sm` up. The current interface language comes first.
 */
export function BilingualInput({ label, value, onChange, required = false, multiline = false, error, hint, className, disabled }: BilingualInputProps) {
  const { tr, lang } = useI18n();
  const uid = useId();
  const hasError = isShown(error);
  const hasHint = isShown(hint);
  const describedBy = [hasError ? `${uid}error` : null, hasHint ? `${uid}hint` : null].filter(Boolean).join(' ') || undefined;
  const bothFilled = value.ar.trim() !== '' && value.en.trim() !== '';

  const part = (code: 'ar' | 'en') => {
    const invalid = hasError && (bothFilled || value[code].trim() === '');
    const shared = {
      value: value[code],
      dir: code === 'ar' ? ('rtl' as const) : ('ltr' as const),
      lang: code,
      disabled,
      invalid,
      'aria-describedby': describedBy,
    };
    return (
      <Field key={code} label={`${label} (${tr(code === 'ar' ? m.arabic : m.english)})`} required={required === true || (required === 'either' && code === lang)}>
        {multiline ? (
          <Textarea {...shared} onChange={(event) => onChange({ ...value, [code]: event.target.value })} />
        ) : (
          <Input {...shared} onChange={(event) => onChange({ ...value, [code]: event.target.value })} />
        )}
      </Field>
    );
  };

  return (
    <div className={cn('min-w-0', className)}>
      <div className="grid gap-x-3 gap-y-3 sm:grid-cols-2">{lang === 'ar' ? [part('ar'), part('en')] : [part('en'), part('ar')]}</div>
      {hasHint ? (
        <p id={`${uid}hint`} className="mt-1.5 text-[13px] text-ink-2">
          {hint}
        </p>
      ) : null}
      {hasError ? (
        <p id={`${uid}error`} className="mt-1.5 flex items-start gap-1.5 text-[13px] font-medium text-bad">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{error}</span>
        </p>
      ) : null}
    </div>
  );
}

/* -------------------------------- QtyStepper ------------------------------ */

export interface QtyStepperProps {
  value: number;
  onChange: (value: number) => void;
  /** Default 0. */
  min?: number;
  max?: number;
  /** Default 1. */
  step?: number;
  /** `md` 36px, `lg` 48px (cart lines on a till), `touch` 56px. */
  size?: 'md' | 'lg' | 'touch';
  /** Accessible name — what is being counted. */
  label: string;
  className?: string;
  disabled?: boolean;
}

/** − value + for cart lines and requisition quantities. */
export function QtyStepper({ value, onChange, min = 0, max, step = 1, size = 'md', label, className, disabled = false }: QtyStepperProps) {
  const { tr, num } = useI18n();
  const control = useFieldControl({ group: true });
  const places = decimalsOfStep(step);
  const move = (delta: number) => onChange(clamp(Number((value + delta).toFixed(places)), min, max));
  const touch = size === 'touch';
  const large = size === 'lg';
  const button = cn(
    'grid shrink-0 place-items-center text-ink-2 transition-[color,background-color,border-color] focus-visible:-outline-offset-2',
    'not-disabled:hover:bg-sunken not-disabled:hover:text-ink disabled:cursor-not-allowed disabled:text-ink-3 disabled:opacity-50',
    touch ? 'w-14' : large ? 'w-12' : 'w-9',
  );
  const iconSize = touch ? 'size-6' : large ? 'size-5' : 'size-4';
  return (
    <div
      role="group"
      aria-label={control.labelId ? undefined : label}
      aria-labelledby={control.labelId}
      aria-describedby={control.describedBy}
      className={cn(
        'inline-flex items-stretch self-start overflow-hidden rounded-md border border-line-strong bg-surface',
        touch ? 'h-14' : large ? 'h-12' : 'h-9',
        disabled && 'bg-sunken',
        className,
      )}
    >
      <button type="button" className={button} onClick={() => move(-step)} disabled={disabled || value <= min} aria-label={`${label}: ${tr(m.decrease)}`}>
        <Minus className={iconSize} aria-hidden="true" />
      </button>
      <output
        aria-live="polite"
        className={cn(
          'num grid place-items-center border-x border-line px-2 font-semibold text-ink',
          touch ? 'min-w-16 text-lg' : large ? 'min-w-14 text-base' : 'min-w-11 text-sm',
        )}
      >
        {num(value, places)}
      </output>
      <button
        type="button"
        className={button}
        onClick={() => move(step)}
        disabled={disabled || (max !== undefined && value >= max)}
        aria-label={`${label}: ${tr(m.increase)}`}
      >
        <Plus className={iconSize} aria-hidden="true" />
      </button>
    </div>
  );
}
