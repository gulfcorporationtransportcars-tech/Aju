/** Shared pieces of the kitchen screens: quantities in smart units, cost rates, stock status, staff names, the quantity input. */
import { useId, type ReactNode } from 'react';
import {
  CalendarX,
  CircleCheck,
  CircleHelp,
  CircleX,
  ClipboardList,
  Flame,
  Grab,
  PackageMinus,
  Soup,
  Undo2,
  Worm,
  type LucideIcon,
} from 'lucide-react';
import { findUser } from '@/core/auth';
import { translate, useI18n, type Msg } from '@/core/i18n';
import type { Lang } from '@/core/types';
import { Badge, cn, NumberInput, Select, type Tone } from '@/core/ui';
import {
  STOCK_STATUS_LABELS,
  WASTAGE_REASON_LABELS,
  type IngredientUnit,
  type MenuItem,
  type MilliBaisa,
  type RestaurantData,
  type StockStatus,
  type WastageEntry,
  type WastageReason,
} from '@/sectors/restaurant/data';
import { fromDisplay, smartQty, toDisplay, unitChoices, unitRate, type DisplayUnit } from '../lib';
import { m, UNIT_LABELS, UNIT_NAMES, type CountForms } from '../messages';

/* ---------------------------------- counts --------------------------------- */

/** A counted noun with the right plural: "1 entry", "3 entries" / "قيد واحد", "3 قيود", "12 قيداً". */
export function countText(n: number, forms: CountForms, lang: Lang): string {
  const count = Math.abs(Math.round(n));
  let template: string;
  if (lang === 'ar') {
    const tail = count % 100;
    template = count === 1 ? forms.ar[0] : count === 2 ? forms.ar[1] : count === 0 || (tail >= 3 && tail <= 10) ? forms.ar[2] : forms.ar[3];
  } else {
    template = count === 1 ? forms.en[0] : forms.en[1];
  }
  return template.replace('{n}', new Intl.NumberFormat('en-US').format(count));
}

/* ---------------------------------- people --------------------------------- */

/** Name of an employee in the interface language; the employee id when the person is no longer on the staff list. */
export function staffName(employeeId: string | undefined, lang: Lang): string {
  const user = findUser(employeeId);
  if (!user) return employeeId || '—';
  return (lang === 'ar' ? user.name_ar || user.name_en : user.name_en || user.name_ar) || employeeId || '—';
}

/** Name of an employee in both languages, for printed documents. */
export function staffBi(employeeId: string | undefined): Msg {
  const user = findUser(employeeId);
  return user ? { en: user.name_en, ar: user.name_ar } : { en: employeeId ?? '—', ar: employeeId ?? '—' };
}

/* -------------------------------- quantities ------------------------------- */

/** A stock quantity as plain text in its best unit: `2.6 kg` / `2.6 كجم` (for messages, aria labels and CSV). */
export function qtyString(qty: number, unit: IngredientUnit, lang: Lang, opts: { signed?: boolean } = {}): string {
  const smart = smartQty(Math.abs(qty), unit);
  const sign = qty < 0 ? '−' : opts.signed && qty > 0 ? '+' : '';
  // The number is isolated left-to-right so the sign and the digits keep their order inside Arabic text.
  return `⁦${sign}${smart.text}⁩ ${translate(UNIT_LABELS[smart.unit], lang)}`;
}

/** A stock quantity in its best unit: kilograms or litres from 1,000 base units up. */
export function Qty({
  value,
  unit,
  signed = false,
  className,
  strong = false,
}: {
  value: number;
  unit: IngredientUnit;
  /** Print a plus sign on increases (movements). */
  signed?: boolean;
  strong?: boolean;
  className?: string;
}) {
  const { tr } = useI18n();
  const smart = smartQty(Math.abs(value), unit);
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : '';
  return (
    <span className={cn('whitespace-nowrap', strong && 'font-semibold', className)}>
      <span className="num">{`${sign}${smart.text}`}</span> <span className="text-[0.93em]">{tr(UNIT_LABELS[smart.unit])}</span>
    </span>
  );
}

/** Average cost of an ingredient per kilogram, litre or piece: `3.400 / kg`. */
export function UnitCost({ costMilli, unit, className }: { costMilli: MilliBaisa; unit: IngredientUnit; className?: string }) {
  const { tr } = useI18n();
  const rate = unitRate(costMilli, unit);
  return (
    <span className={cn('whitespace-nowrap', className)}>
      <span className="num">{rate.text}</span>
      <span className="text-[0.93em] text-ink-2">{` / ${tr(UNIT_LABELS[rate.per])}`}</span>
    </span>
  );
}

/** The cost rate as plain text: `3.400 / kg`. */
export function unitCostString(costMilli: MilliBaisa, unit: IngredientUnit, lang: Lang): string {
  const rate = unitRate(costMilli, unit);
  return `⁦${rate.text}⁩ / ${translate(UNIT_LABELS[rate.per], lang)}`;
}

/* ---------------------------------- status --------------------------------- */

export const STOCK_LOOK: Record<StockStatus, { tone: Tone; icon: LucideIcon }> = {
  ok: { tone: 'good', icon: CircleCheck },
  low: { tone: 'warn', icon: PackageMinus },
  out: { tone: 'bad', icon: CircleX },
};

/** Stock status as icon + label. */
export function StockBadge({ status, size }: { status: StockStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const look = STOCK_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(STOCK_STATUS_LABELS[status])}
    </Badge>
  );
}

/** "Count needed": sales went past the records, so the shelf and the books disagree until the next count. */
export function CountNeededBadge({ size }: { size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone="info" icon={ClipboardList} size={size}>
      {tr(m.countNeeded)}
    </Badge>
  );
}

/* --------------------------------- wastage --------------------------------- */

export const WASTAGE_REASON_ICON: Record<WastageReason, LucideIcon> = {
  expired: CalendarX,
  spoiled: Worm,
  overcooked: Flame,
  dropped: Grab,
  returned: Undo2,
  staff_meal: Soup,
  other: CircleHelp,
};

/** A wastage reason as icon + label. */
export function ReasonBadge({ reason, size }: { reason: WastageReason; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge icon={WASTAGE_REASON_ICON[reason]} size={size}>
      {tr(WASTAGE_REASON_LABELS[reason])}
    </Badge>
  );
}

export interface WastedThing {
  kind: 'ingredient' | 'dish';
  name_ar: string;
  name_en: string;
  /** Portion size of a wasted dish. */
  size_ar?: string;
  size_en?: string;
  /** Unit of a wasted ingredient (a dish is counted in portions). */
  unit?: IngredientUnit;
  item?: MenuItem;
}

/** What a wastage entry wrote off: the ingredient, or the prepared dish and its size. */
export function wastedThing(data: Pick<RestaurantData, 'ingredients' | 'items'>, entry: WastageEntry): WastedThing {
  if (entry.menuItemId) {
    const item = data.items.find((i) => i.id === entry.menuItemId);
    const size = entry.sizeId ? item?.sizes?.find((s) => s.id === entry.sizeId) : undefined;
    const thing: WastedThing = { kind: 'dish', name_ar: item?.name_ar ?? entry.menuItemId, name_en: item?.name_en ?? entry.menuItemId };
    if (item) thing.item = item;
    if (size) {
      thing.size_ar = size.name_ar;
      thing.size_en = size.name_en;
    }
    return thing;
  }
  const ingredient = data.ingredients.find((i) => i.id === entry.ingredientId);
  const thing: WastedThing = { kind: 'ingredient', name_ar: ingredient?.name_ar ?? entry.ingredientId ?? '', name_en: ingredient?.name_en ?? entry.ingredientId ?? '' };
  if (ingredient) thing.unit = ingredient.unit;
  return thing;
}

/* ------------------------------ quantity input ----------------------------- */

export interface QtyInputProps {
  /** Quantity in base units (g / ml / pcs), or `null` while empty. */
  value: number | null;
  onChange: (value: number | null) => void;
  unit: IngredientUnit;
  /** Unit the number is typed in. */
  display: DisplayUnit;
  onDisplayChange: (display: DisplayUnit) => void;
  /** Negative quantities are accepted (an add-on that takes an ingredient out). */
  allowNegative?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  inputSize?: 'md' | 'lg' | 'touch';
  'aria-label'?: string;
  autoFocus?: boolean;
  className?: string;
  placeholder?: string;
}

/**
 * A quantity typed in grams or kilograms (millilitres or litres); the caller always receives base units.
 * Switching the unit keeps the typed number and reads it in the new unit. Place it inside a `Field`: the
 * number is the labelled control, the unit picker names itself.
 */
export function QtyInput({
  value,
  onChange,
  unit,
  display,
  onDisplayChange,
  allowNegative = false,
  invalid,
  disabled,
  inputSize = 'md',
  'aria-label': ariaLabel,
  autoFocus,
  className,
  placeholder,
}: QtyInputProps) {
  const { tr } = useI18n();
  const unitId = useId();
  const choices = unitChoices(unit);
  const shown = value === null ? null : toDisplay(value, display);
  const switchUnit = (next: DisplayUnit) => {
    if (next === display) return;
    onDisplayChange(next);
    if (shown !== null) onChange(fromDisplay(shown, next));
  };
  return (
    <div className={cn('flex min-w-0 items-stretch gap-2', className)}>
      <NumberInput
        value={shown}
        onChange={(typed) => onChange(typed === null ? null : fromDisplay(typed, display))}
        min={allowNegative ? undefined : 0}
        decimals={3}
        step={display === 'pcs' ? 1 : display === 'g' || display === 'ml' ? 10 : 0.1}
        suffix={choices.length > 1 ? undefined : tr(UNIT_LABELS[display])}
        invalid={invalid}
        disabled={disabled}
        inputSize={inputSize}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        placeholder={placeholder}
        className="min-w-0 flex-1"
      />
      {choices.length > 1 ? (
        <Select
          id={unitId}
          aria-label={tr(m.unitPicker)}
          value={display}
          onChange={(next) => switchUnit(next as DisplayUnit)}
          options={choices.map((choice) => ({ value: choice, label: tr(UNIT_LABELS[choice]) }))}
          disabled={disabled}
          inputSize={inputSize}
          className={cn('shrink-0', inputSize === 'touch' ? 'w-28' : 'w-[5.5rem]')}
        />
      ) : null}
    </div>
  );
}

/** The unit names written out, for a caption under a unit picker. */
export function unitName(display: DisplayUnit, lang: Lang): string {
  return translate(UNIT_NAMES[display], lang);
}

/* ---------------------------------- layout --------------------------------- */

/** A titled block inside a drawer or a dialog. */
export function Section({ title, subtitle, actions, children, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0', className)}>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {subtitle != null ? <p className="mt-0.5 text-[13px] text-ink-2">{subtitle}</p> : null}
        </div>
        {actions != null ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
