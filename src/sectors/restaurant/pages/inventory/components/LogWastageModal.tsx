/**
 * "Log wastage" — built for a kitchen tablet: big targets, an ingredient or a prepared dish (exploded through
 * its recipe), a quantity, a reason and an optional note. The cost is shown before logging and again on the
 * confirmation, with the stock that is left.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { CircleCheck, CookingPot, Package, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, cn, Combobox, Field, Modal, Money, QtyStepper, SegmentedControl, Textarea, useToast, useTouchUi } from '@/core/ui';
import {
  INGREDIENT_CATEGORY_LABELS,
  WASTAGE_REASONS,
  WASTAGE_REASON_LABELS,
  costLookup,
  errorMessage,
  ingredientCost,
  inventoryRows,
  logWastage,
  menuByCategory,
  portionUsage,
  resolveSize,
  usageCost,
  useRestaurant,
  type RestaurantError,
  type WastageEntry,
  type WastageReason,
} from '@/sectors/restaurant/data';
import { bigUnitOf, displayUnitFor, fromDisplay, type DisplayUnit } from '../lib';
import { COUNTS, m, UNIT_LABELS } from '../messages';
import { countText, Qty, QtyInput, qtyString, WASTAGE_REASON_ICON, wastedThing } from './common';

type Kind = 'ingredient' | 'dish';

/** Quick quantities offered under the quantity field, in the display unit they read best in. */
const QUICK: Record<'g' | 'ml' | 'pcs', readonly { value: number; unit: DisplayUnit }[]> = {
  g: [
    { value: 100, unit: 'g' },
    { value: 250, unit: 'g' },
    { value: 500, unit: 'g' },
    { value: 1, unit: 'kg' },
  ],
  ml: [
    { value: 100, unit: 'ml' },
    { value: 250, unit: 'ml' },
    { value: 500, unit: 'ml' },
    { value: 1, unit: 'l' },
  ],
  pcs: [
    { value: 1, unit: 'pcs' },
    { value: 2, unit: 'pcs' },
    { value: 5, unit: 'pcs' },
    { value: 10, unit: 'pcs' },
  ],
};

export interface LogWastageModalProps {
  /** Ingredient to start with (coming from the inventory screen). */
  initialIngredientId?: string | null;
  onClose: () => void;
}

export function LogWastageModal({ initialIngredientId, onClose }: LogWastageModalProps) {
  const { tr, L, lang, money } = useI18n();
  // Logged on the kitchen tablet: the kit's labels, badges and dialog controls grow to the touch floor while it is open.
  useTouchUi();
  const toast = useToast();
  const formId = useId();
  const reasonLabelId = useId();
  const data = useRestaurant();
  const rows = useMemo(() => inventoryRows(data), [data]);
  const menu = useMemo(() => menuByCategory(data), [data]);
  const costOf = useMemo(() => costLookup(data, data.activeBranchId), [data]);

  const startRow = initialIngredientId ? rows.find((row) => row.id === initialIngredientId) : undefined;
  const [kind, setKind] = useState<Kind>('ingredient');
  const [ingredientId, setIngredientId] = useState<string | null>(startRow?.id ?? null);
  const [qty, setQty] = useState<number | null>(null);
  const [display, setDisplay] = useState<DisplayUnit>(startRow ? displayUnitFor(startRow.packQty, startRow.unit) : 'g');
  const [itemId, setItemId] = useState<string | null>(null);
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [portions, setPortions] = useState(1);
  const [reason, setReason] = useState<WastageReason | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<RestaurantError | null>(null);
  const [done, setDone] = useState<WastageEntry | null>(null);

  const ingredient = ingredientId ? rows.find((row) => row.id === ingredientId) : undefined;
  const item = itemId ? data.items.find((i) => i.id === itemId) : undefined;
  const size = item ? resolveSize(item, sizeId) : undefined;
  const usage = useMemo(() => (item ? portionUsage(data, item.id, size?.id, [], portions) : null), [data, item, size, portions]);

  const overStock = kind === 'ingredient' && !!ingredient && qty !== null && qty > ingredient.stockQty;
  const noRecipe = kind === 'dish' && !!item && !!usage && usage.size === 0;
  const cost =
    kind === 'ingredient' ? (ingredient && qty !== null && qty > 0 ? ingredientCost(qty, ingredient.costMilli) : null) : usage && usage.size > 0 ? usageCost(usage, costOf) : null;
  const targetReady = kind === 'ingredient' ? !!ingredient && qty !== null && qty > 0 && !overStock : !!item && !noRecipe && portions > 0;
  const invalid = !targetReady || reason === null;

  const chooseIngredient = (id: string | null) => {
    setIngredientId(id);
    setQty(null);
    setError(null);
    const row = id ? rows.find((r) => r.id === id) : undefined;
    if (row) setDisplay(row.unit === 'pcs' ? 'pcs' : displayUnitFor(Math.min(row.packQty, 999), row.unit));
  };

  const chooseItem = (id: string | null) => {
    setItemId(id);
    setSizeId(null);
    setPortions(1);
    setError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || reason === null) return;
    const result =
      kind === 'ingredient'
        ? logWastage({ ingredientId: ingredient!.id, qty: qty!, reason, note })
        : logWastage({ menuItemId: item!.id, ...(size ? { sizeId: size.id } : {}), qty: portions, reason, note });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDone(result.value);
    toast.success(tr(m.logToast, { number: result.value.number }), { description: tr(m.logToastBody, { cost: money(result.value.cost) }) });
  };

  const another = () => {
    setDone(null);
    setQty(null);
    setPortions(1);
    setReason(null);
    setNote('');
    setError(null);
  };

  if (done) {
    const thing = wastedThing(data, done);
    const left = done.ingredientId ? rows.find((row) => row.id === done.ingredientId) : undefined;
    const name = lang === 'ar' ? thing.name_ar : thing.name_en;
    const sizeName = lang === 'ar' ? thing.size_ar : thing.size_en;
    const what =
      thing.kind === 'dish'
        ? `${countText(done.qty, COUNTS.portions, lang)} ${name}${sizeName ? ` (${sizeName})` : ''}`
        : `${qtyString(done.qty, thing.unit ?? 'pcs', lang)} ${name}`;
    return (
      <Modal
        open
        onClose={onClose}
        size="md"
        title={tr(m.logDoneTitle)}
        footer={
          <>
            <Button size="touch" icon={Plus} onClick={another} data-testid="wastage-another">
              {tr(m.logAnother)}
            </Button>
            <Button size="touch" variant="primary" onClick={onClose} data-testid="wastage-done">
              {tr(common.done)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col items-center gap-3 py-2 text-center" data-testid="wastage-result">
          <span className="grid size-14 place-items-center rounded-full bg-good-soft text-good">
            <CircleCheck className="size-8" aria-hidden="true" />
          </span>
          <p className="text-base text-ink">
            <span className="num font-semibold">{done.number}</span>
            <br />
            <span className="text-ink-2">{what}</span>
          </p>
          <div className="grid w-full gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-canvas px-4 py-3">
              <p className="text-[13px] text-ink-2">{tr(m.logDoneCost)}</p>
              <p className="mt-0.5 text-2xl font-semibold text-ink">
                <Money value={done.cost} />
              </p>
            </div>
            {left ? (
              <div className="rounded-lg border border-line bg-canvas px-4 py-3">
                <p className="text-[13px] text-ink-2">{tr(m.logDoneStock)}</p>
                <p className="mt-0.5 text-2xl font-semibold text-ink">
                  <Qty value={left.stockQty} unit={left.unit} />
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-line bg-canvas px-4 py-3 text-start">
                <p className="text-[13px] text-ink-2">{tr(m.entryComponents)}</p>
                <p className="mt-0.5 text-sm text-ink">{countText(done.components.length, COUNTS.ingredients, lang)}</p>
              </div>
            )}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={tr(m.logTitle)}
      footer={
        <>
          <Button size="touch" onClick={onClose}>
            {tr(common.cancel)}
          </Button>
          <Button size="touch" variant="primary" icon={Trash2} type="submit" form={formId} disabled={invalid} data-testid="wastage-submit">
            {tr(m.logSubmit)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-5" noValidate>
        {error ? <Alert tone="bad">{tr(errorMessage(error))}</Alert> : null}

        <SegmentedControl<Kind>
          label={tr(m.logKind)}
          size="touch"
          block
          value={kind}
          onChange={(next) => {
            setKind(next);
            setError(null);
          }}
          options={[
            { value: 'ingredient', label: tr(m.kindIngredient), icon: Package, testId: 'wastage-kind-ingredient' },
            { value: 'dish', label: tr(m.kindDish), icon: CookingPot, testId: 'wastage-kind-dish' },
          ]}
        />

        {kind === 'ingredient' ? (
          <>
            <Field label={tr(m.pickIngredient)} required hint={ingredient ? tr(m.logOnHand, { qty: qtyString(ingredient.stockQty, ingredient.unit, lang) }) : undefined}>
              <Combobox
                inputSize="touch"
                options={rows
                  .filter((row) => row.active || row.id === ingredientId)
                  .map((row) => ({ value: row.id, label: L(row), hint: `${tr(INGREDIENT_CATEGORY_LABELS[row.category])}, ${qtyString(row.stockQty, row.unit, lang)}` }))}
                value={ingredientId}
                onChange={chooseIngredient}
                placeholder={tr(m.chooseIngredient)}
                clearable
              />
            </Field>
            {ingredient ? (
              <div className="flex flex-col gap-2">
                <Field
                  label={tr(m.logQty)}
                  required
                  error={overStock ? tr(m.logOverStock, { qty: qtyString(ingredient.stockQty, ingredient.unit, lang) }) : undefined}
                >
                  <QtyInput value={qty} onChange={setQty} unit={ingredient.unit} display={display} onDisplayChange={setDisplay} inputSize="touch" />
                </Field>
                <div className="flex flex-wrap gap-2" role="group" aria-label={tr(m.quickAmounts)}>
                  {QUICK[ingredient.unit].map((quick) => {
                    const base = fromDisplay(quick.value, quick.unit);
                    return (
                      <Button
                        key={`${quick.value}${quick.unit}`}
                        size="lg"
                        className="min-h-12 min-w-20"
                        disabled={base > ingredient.stockQty}
                        aria-pressed={qty === base}
                        onClick={() => {
                          setQty(base);
                          setDisplay(quick.unit);
                        }}
                      >
                        <span className="num">{quick.value}</span>&nbsp;{tr(UNIT_LABELS[quick.unit])}
                      </Button>
                    );
                  })}
                  <Button
                    size="lg"
                    className="min-h-12"
                    disabled={ingredient.stockQty <= 0}
                    aria-pressed={qty === ingredient.stockQty && ingredient.stockQty > 0}
                    onClick={() => {
                      setQty(ingredient.stockQty);
                      setDisplay(ingredient.unit === 'pcs' ? 'pcs' : ingredient.stockQty >= 1000 ? bigUnitOf(ingredient.unit) : ingredient.unit);
                    }}
                  >
                    {tr(m.quickAll)}
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <Field label={tr(m.pickDish)} required>
              <Combobox
                inputSize="touch"
                options={menu.flatMap(({ category, items }) => items.map((menuItem) => ({ value: menuItem.id, label: L(menuItem), hint: L(category) })))}
                value={itemId}
                onChange={chooseItem}
                placeholder={tr(m.pickDishPlaceholder)}
                clearable
              />
            </Field>
            {item && item.sizes && item.sizes.length > 0 && size ? (
              <Field label={tr(m.pickSize)}>
                <SegmentedControl
                  label={tr(m.pickSize)}
                  size="touch"
                  block
                  value={size.id}
                  onChange={setSizeId}
                  options={item.sizes.map((s) => ({ value: s.id, label: L(s) }))}
                />
              </Field>
            ) : null}
            {item ? (
              <Field label={tr(m.logPortions)} required>
                <QtyStepper value={portions} onChange={setPortions} min={1} max={99} size="touch" label={tr(m.logPortions)} />
              </Field>
            ) : null}
            {noRecipe ? <Alert tone="warn">{tr(m.logDishNoRecipe)}</Alert> : null}
          </>
        )}

        <div>
          <p id={reasonLabelId} className="mb-1.5 text-sm font-medium text-ink">
            {tr(m.logReason)}
            <span className="ms-0.5 text-bad" aria-hidden="true">
              *
            </span>
          </p>
          <div role="group" aria-labelledby={reasonLabelId} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {WASTAGE_REASONS.map((value) => {
              const Icon = WASTAGE_REASON_ICON[value];
              const selected = reason === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setReason(value)}
                  data-testid={`wastage-reason-${value}`}
                  className={cn(
                    'flex min-h-14 items-center gap-2 rounded-md border px-3 py-2 text-start text-[15px] font-medium transition-[color,background-color,border-color]',
                    selected ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line-strong bg-surface text-ink hover:bg-canvas',
                  )}
                >
                  <Icon className="size-5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 leading-tight">{tr(WASTAGE_REASON_LABELS[value])}</span>
                </button>
              );
            })}
          </div>
        </div>

        <Field label={tr(m.logNote)}>
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={200} placeholder={tr(m.logNotePlaceholder)} className="text-base" name="wastage-note" />
        </Field>

        <div className="rounded-lg border border-line bg-canvas px-4 py-3" aria-live="polite" data-testid="wastage-cost">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="text-sm text-ink-2">{tr(m.logCostPreview)}</span>
            {cost === null ? <span className="text-sm text-ink-3">{tr(m.logChooseFirst)}</span> : <Money value={cost} strong className="text-xl" />}
          </div>
          {kind === 'dish' && usage && usage.size > 0 ? (
            <div className="mt-2 border-t border-line pt-2">
              <p className="text-[13px] font-medium text-ink">{tr(m.logDishBreakdown)}</p>
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-ink-2">
                {Array.from(usage, ([id, used]) => {
                  const row = rows.find((r) => r.id === id);
                  return row ? (
                    <li key={id} className="whitespace-nowrap">
                      <Qty value={used} unit={row.unit} /> {L(row)}
                    </li>
                  ) : null;
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
