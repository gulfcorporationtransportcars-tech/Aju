/**
 * The item sheet: portion size, modifier groups with their min / max rule, quantity, kitchen note with quick
 * chips and a live line total. Opens for items with sizes or options, and again when a draft line is edited.
 */
import { useId, useMemo, useState } from 'react';
import { Check, CircleAlert, MessageSquareText, Plus } from 'lucide-react';
import { lineTotal } from '@/core/money';
import { useI18n } from '@/core/i18n';
import type { Msg } from '@/core/types';
import { Alert, Badge, Button, cn, Field, Modal, Money, QtyStepper, Textarea } from '@/core/ui';
import {
  errorMessage,
  MAX_LINE_QTY,
  rc,
  resolveSize,
  unitPriceOf,
  useRestaurant,
  type MenuItem,
  type ModifierGroup,
  type OrderLine,
  type RestaurantError,
  type Station,
} from '@/sectors/restaurant/data';
import { chosenInGroup, groupRule, groupsOf, missingGroups, NOTE_MAX, noteHasPhrase, optionLocked, toggleNotePhrase, toggleOption, validSelection } from '../lib';
import { m } from '../messages';
import { TOUCH_ALERT, TOUCH_BADGE, TOUCH_FORM } from './bits';

const QUICK_NOTES: Record<Station, readonly Msg[]> = {
  kitchen: [m.noteNoOnion, m.noteExtraSpicy, m.noteWellDone, m.noteLessSalt, m.noteSauceAside, m.noteNutAllergy],
  barista: [m.noteLessSugar, m.noteNoSugar, m.noteExtraHot, m.noteLessIce, m.noteToGoCup, m.noteNutAllergy],
};

export interface ItemSheetChoice {
  itemId: string;
  sizeId?: string;
  modifierOptionIds: string[];
  qty: number;
  note: string;
}

export interface ItemSheetProps {
  open: boolean;
  onClose: () => void;
  /** The menu item to configure; `null` keeps the sheet closed. */
  itemId: string | null;
  /** The draft line being edited, when the sheet was opened from the cart. */
  line: OrderLine | null;
  /** Add or update the line. Returns the store's refusal, or `null` when it went through. */
  onSubmit: (choice: ItemSheetChoice) => RestaurantError | null;
}

export function ItemSheet({ open, onClose, itemId, line, onSubmit }: ItemSheetProps) {
  const items = useRestaurant((s) => s.items);
  const allGroups = useRestaurant((s) => s.modifierGroups);
  const item = itemId ? items.find((i) => i.id === itemId) : undefined;
  const groups = useMemo(() => (item ? groupsOf(item, allGroups) : []), [item, allGroups]);
  if (!item) return null;
  return <SheetForm open={open} onClose={onClose} item={item} groups={groups} line={line} onSubmit={onSubmit} />;
}

interface SheetFormProps {
  open: boolean;
  onClose: () => void;
  item: MenuItem;
  groups: readonly ModifierGroup[];
  line: OrderLine | null;
  onSubmit: (choice: ItemSheetChoice) => RestaurantError | null;
}

function SheetForm({ open, onClose, item, groups, line, onSubmit }: SheetFormProps) {
  const { tr, L, lang, num, amount } = useI18n();
  const formId = useId();
  const [sizeId, setSizeId] = useState<string | undefined>(() => resolveSize(item, line?.size?.id)?.id ?? resolveSize(item)?.id);
  const [selected, setSelected] = useState<string[]>(() => (line ? validSelection(groups, line.modifiers.map((mod) => mod.optionId)) : []));
  const [qty, setQty] = useState(line?.qty ?? 1);
  const [note, setNote] = useState(line?.note ?? '');
  const [failure, setFailure] = useState<RestaurantError | null>(null);

  const size = item.sizes?.find((s) => s.id === sizeId);
  const chosenOptions = groups.flatMap((group) => group.options.filter((option) => selected.includes(option.id)));
  const unitPrice = unitPriceOf(item, size, chosenOptions);
  const total = lineTotal(unitPrice, qty);
  const missing = missingGroups(groups, selected);
  // An item marked sold out can still be corrected on a line that was keyed before, but not added anew.
  const soldOut = !item.available && !line;
  const other = lang === 'ar' ? item.name_en : item.name_ar;
  const description = L(item, 'description');

  const submit = () => {
    if (missing.length > 0 || soldOut) return;
    const refusal = onSubmit({ itemId: item.id, ...(sizeId ? { sizeId } : {}), modifierOptionIds: selected, qty, note: note.trim() });
    setFailure(refusal);
  };

  const ruleText = (group: ModifierGroup): string => {
    const rule = groupRule(group);
    switch (rule.kind) {
      case 'exactly':
        return tr(m.chooseExactly, { n: rule.n });
      case 'upTo':
        return tr(m.chooseUpTo, { n: rule.n });
      case 'range':
        return tr(m.chooseRange, { min: rule.min, max: rule.max });
      case 'atLeast':
        return tr(m.chooseAtLeast, { n: rule.n });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={<span className="text-lg">{L(item)}</span>}
      description={
        other && other !== L(item) ? (
          <span lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'} className="block text-end text-[15px]">
            {other}
          </span>
        ) : undefined
      }
      footer={
        <div className="flex w-full flex-col gap-2">
          {failure ? (
            <p role="alert" className="flex items-start gap-1.5 text-[15px] font-medium text-bad">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{tr(errorMessage(failure))}</span>
            </p>
          ) : missing.length > 0 ? (
            <p className="flex items-start gap-1.5 text-[15px] font-medium text-warn" data-testid="pos-sheet-missing">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{tr(m.groupMissing, { group: L(missing[0]!) })}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <QtyStepper size="touch" label={tr(m.quantity)} value={qty} onChange={setQty} min={1} max={MAX_LINE_QTY} />
            <Button
              size="touch"
              variant="primary"
              type="submit"
              form={formId}
              icon={line ? Check : Plus}
              disabled={missing.length > 0 || soldOut}
              className="min-w-0 flex-1 basis-56 px-4"
              data-testid="pos-sheet-submit"
            >
              <span className="flex flex-wrap items-baseline justify-center gap-x-2.5">
                <span>{tr(line ? m.updateLine : m.addToOrder)}</span>
                <Money value={total} tone="none" className="font-semibold" />
              </span>
            </Button>
          </div>
        </div>
      }
    >
      <form
        id={formId}
        className={cn('flex flex-col gap-5', TOUCH_FORM)}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {description ? <p className="text-[15px] text-ink-2">{description}</p> : null}
        {soldOut ? <Alert tone="warn" className={TOUCH_ALERT}>{tr(m.itemSoldOutNow)}</Alert> : null}

        {item.sizes?.length ? (
          <fieldset>
            <legend className="mb-2 text-base font-semibold text-ink">{tr(m.portionSize)}</legend>
            <div role="radiogroup" aria-label={tr(m.portionSize)} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {item.sizes.map((option) => {
                const chosen = option.id === sizeId;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    onClick={() => setSizeId(option.id)}
                    data-testid={`pos-size-${option.id}`}
                    className={cn(
                      'flex min-h-16 flex-col justify-center gap-0.5 rounded-xl border-2 px-3 py-2 text-start transition-colors',
                      chosen ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong active:bg-sunken',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2 text-base font-semibold text-ink">
                      <span className="min-w-0 truncate">{L(option)}</span>
                      {chosen ? <Check className="size-5 shrink-0 text-accent-ink" aria-hidden="true" /> : null}
                    </span>
                    <Money value={option.price} className="text-[15px] text-ink-2" />
                  </button>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {groups.map((group) => {
          const count = chosenInGroup(group, selected);
          const single = group.max <= 1;
          const unmet = count < group.min;
          return (
            <fieldset key={group.id} data-testid={`pos-group-${group.id}`}>
              <legend className="mb-2 flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-ink">
                <span>{L(group)}</span>
                {group.min > 0 ? (
                  <Badge tone={unmet ? 'warn' : 'good'} icon={unmet ? CircleAlert : Check} className={TOUCH_BADGE}>
                    {tr(m.required)}
                  </Badge>
                ) : null}
                <span className="text-[15px] font-normal text-ink-2">{ruleText(group)}</span>
                {!single ? <span className="num ms-auto text-[15px] font-normal text-ink-2">{tr(m.chosenOf, { n: count, max: Math.min(group.max, group.options.length) })}</span> : null}
              </legend>
              <div role={single ? 'radiogroup' : 'group'} aria-label={L(group)} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {group.options.map((option) => {
                  const chosen = selected.includes(option.id);
                  const locked = optionLocked(group, selected, option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role={single ? 'radio' : 'checkbox'}
                      aria-checked={chosen}
                      disabled={locked}
                      onClick={() => setSelected((current) => toggleOption(group, current, option.id))}
                      data-testid={`pos-option-${option.id}`}
                      className={cn(
                        'flex min-h-14 items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                        chosen ? 'border-accent bg-accent-soft' : 'border-line bg-surface not-disabled:hover:border-line-strong not-disabled:active:bg-sunken',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block text-base leading-snug font-medium text-ink">{L(option)}</span>
                        {option.price > 0 ? <span className="num block text-[15px] font-semibold text-accent-ink">+{amount(option.price)}</span> : null}
                      </span>
                      {chosen ? <Check className="size-5 shrink-0 text-accent-ink" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        <Field label={tr(rc.kitchenNote)} hint={tr(m.kitchenNoteHint)}>
          <Textarea
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={NOTE_MAX}
            placeholder={tr(m.kitchenNotePlaceholder)}
            className="text-base"
            data-testid="pos-sheet-note"
          />
        </Field>
        <div role="group" aria-label={tr(m.quickNotes)} className="-mt-2 flex flex-wrap gap-2">
          {QUICK_NOTES[item.station].map((phrase) => {
            const text = tr(phrase);
            const on = noteHasPhrase(note, text);
            return (
              <button
                key={phrase.en}
                type="button"
                aria-pressed={on}
                onClick={() => setNote((current) => toggleNotePhrase(current, text, lang))}
                className={cn(
                  'inline-flex h-12 items-center gap-1.5 rounded-full border-2 px-4 text-[15px] font-medium transition-colors',
                  on ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink hover:border-line-strong active:bg-sunken',
                )}
              >
                {on ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <MessageSquareText className="size-4 shrink-0 text-ink-3" aria-hidden="true" />}
                {text}
              </button>
            );
          })}
        </div>

        <p className="sr-only" aria-live="polite">
          {tr(m.lineTotal)}: {num(qty)} × {amount(unitPrice)} = {amount(total)}
        </p>
      </form>
    </Modal>
  );
}
