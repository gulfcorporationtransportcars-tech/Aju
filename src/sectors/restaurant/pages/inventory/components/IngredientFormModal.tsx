/** Add an ingredient to the catalogue, or edit one: names, category, purchase pack, shelf life and reorder point. */
import { useId, useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import { Alert, BilingualInput, Button, Field, Modal, MoneyInput, NumberInput, Select, Switch, useToast } from '@/core/ui';
import {
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  INGREDIENT_UNITS,
  addIngredient,
  errorMessage,
  updateIngredient,
  type IngredientCategory,
  type IngredientError,
  type IngredientUnit,
  type InventoryRow,
} from '@/sectors/restaurant/data';
import { bigUnitOf, displayUnitFor, type DisplayUnit } from '../lib';
import { m, UNIT_NAMES } from '../messages';
import { QtyInput } from './common';

export interface IngredientFormModalProps {
  /** The ingredient to edit, or `null` to add one. */
  ingredient: InventoryRow | null;
  onClose: () => void;
  /** Called with the id of the ingredient that was added. */
  onAdded?: (ingredientId: string) => void;
}

interface FormState {
  name: { ar: string; en: string };
  unit: IngredientUnit;
  category: IngredientCategory;
  perishable: boolean;
  shelfLife: number | null;
  packQty: number | null;
  packDisplay: DisplayUnit;
  pack: { ar: string; en: string };
  minQty: number | null;
  minDisplay: DisplayUnit;
  packCost: Baisa | null;
  active: boolean;
}

function initialState(ingredient: InventoryRow | null): FormState {
  if (!ingredient) {
    return {
      name: { ar: '', en: '' },
      unit: 'g',
      category: 'dry_goods',
      perishable: false,
      shelfLife: null,
      packQty: null,
      packDisplay: 'kg',
      pack: { ar: '', en: '' },
      minQty: null,
      minDisplay: 'kg',
      packCost: null,
      active: true,
    };
  }
  return {
    name: { ar: ingredient.name_ar, en: ingredient.name_en },
    unit: ingredient.unit,
    category: ingredient.category,
    perishable: ingredient.perishable,
    shelfLife: ingredient.shelfLifeDays ?? null,
    packQty: ingredient.packQty,
    packDisplay: displayUnitFor(ingredient.packQty, ingredient.unit),
    pack: { ar: ingredient.pack_ar, en: ingredient.pack_en },
    minQty: ingredient.minQty,
    minDisplay: displayUnitFor(ingredient.minQty, ingredient.unit),
    packCost: null,
    active: ingredient.active,
  };
}

export function IngredientFormModal({ ingredient, onClose, onAdded }: IngredientFormModalProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const editing = ingredient !== null;
  const [form, setForm] = useState<FormState>(() => initialState(ingredient));
  const [touched, setTouched] = useState<ReadonlySet<keyof FormState>>(new Set());
  const [error, setError] = useState<IngredientError | null>(null);
  /** The pack cost field holds text that is not an amount: refuse to save it as "no cost". */
  const [packCostUnreadable, setPackCostUnreadable] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setTouched((current) => new Set(current).add(key));
    setError(null);
  };

  const nameMissing = form.name.ar.trim() === '' || form.name.en.trim() === '';
  const packMissing = form.packQty === null || !(form.packQty > 0);
  const shelfMissing = form.perishable && (form.shelfLife === null || !(form.shelfLife > 0));
  const invalid = nameMissing || packMissing || shelfMissing || (!editing && packCostUnreadable);
  const nameError =
    error === 'duplicate_ingredient' || error === 'name_required' ? tr(errorMessage(error)) : touched.has('name') && nameMissing ? tr(m.nameBoth) : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || form.packQty === null) return;
    const shared = {
      name_ar: form.name.ar,
      name_en: form.name.en,
      category: form.category,
      perishable: form.perishable,
      ...(form.shelfLife !== null && form.shelfLife > 0 ? { shelfLifeDays: form.shelfLife } : {}),
      packQty: form.packQty,
      pack_ar: form.pack.ar,
      pack_en: form.pack.en,
      minQty: form.minQty ?? 0,
    };
    if (ingredient) {
      const result = updateIngredient(ingredient.id, { ...shared, active: form.active });
      if (!result.ok) return setError(result.error);
      toast.success(tr(m.ingredientSaved), { description: L(result.value) });
    } else {
      const result = addIngredient({ ...shared, unit: form.unit, ...(form.packCost !== null ? { packCost: form.packCost } : {}) });
      if (!result.ok) return setError(result.error);
      toast.success(tr(m.ingredientAdded), { description: L(result.value) });
      onAdded?.(result.value.id);
    }
    onClose();
  };

  const changeUnit = (unit: IngredientUnit) => {
    setForm((current) => ({ ...current, unit, packDisplay: bigUnitOf(unit), minDisplay: bigUnitOf(unit), packQty: null, minQty: null }));
    setError(null);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={ingredient ? tr(m.ingredientEditTitle, { name: L(ingredient) }) : tr(m.ingredientAddTitle)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button variant="primary" type="submit" form={formId} disabled={invalid} data-testid="ingredient-submit">
            {editing ? tr(common.saveChanges) : tr(m.addIngredient)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && error !== 'duplicate_ingredient' && error !== 'name_required' ? <Alert tone="bad">{tr(errorMessage(error))}</Alert> : null}
        <BilingualInput label={tr(m.fieldName)} value={form.name} onChange={(value) => set('name', value)} required error={nameError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.fieldCategory)} required>
            <Select
              value={form.category}
              onChange={(value) => set('category', value as IngredientCategory)}
              options={INGREDIENT_CATEGORIES.map((category) => ({ value: category, label: tr(INGREDIENT_CATEGORY_LABELS[category]) }))}
              name="ingredient-category"
            />
          </Field>
          <Field label={tr(m.fieldUnit)} hint={editing ? undefined : tr(m.fieldUnitHint)} required>
            <Select
              value={form.unit}
              onChange={(value) => changeUnit(value as IngredientUnit)}
              options={INGREDIENT_UNITS.map((unit) => ({ value: unit, label: tr(UNIT_NAMES[unit]) }))}
              disabled={editing}
              name="ingredient-unit"
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.fieldPackQty)} required error={touched.has('packQty') && packMissing ? tr(m.packQtyRequired) : undefined}>
            <QtyInput
              value={form.packQty}
              onChange={(value) => set('packQty', value)}
              unit={form.unit}
              display={form.packDisplay}
              onDisplayChange={(display) => setForm((current) => ({ ...current, packDisplay: display }))}
            />
          </Field>
          <Field label={tr(m.fieldMinQty)} hint={tr(m.fieldMinQtyHint)}>
            <QtyInput
              value={form.minQty}
              onChange={(value) => set('minQty', value)}
              unit={form.unit}
              display={form.minDisplay}
              onDisplayChange={(display) => setForm((current) => ({ ...current, minDisplay: display }))}
            />
          </Field>
        </div>
        <BilingualInput label={tr(m.fieldPackLabel)} value={form.pack} onChange={(value) => set('pack', value)} hint={tr(m.fieldPackLabelHint)} />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Switch checked={form.perishable} onChange={(value) => set('perishable', value)} label={tr(m.fieldPerishable)} className="sm:pt-7" />
          <Field
            label={tr(m.fieldShelfLife)}
            hint={tr(m.fieldShelfLifeHint)}
            required={form.perishable}
            error={touched.has('shelfLife') && shelfMissing ? tr(m.shelfLifeRequired) : undefined}
          >
            <NumberInput value={form.shelfLife} onChange={(value) => set('shelfLife', value)} min={1} max={3650} suffix={tr(m.daysSuffix)} />
          </Field>
        </div>
        {editing ? (
          <Switch checked={form.active} onChange={(value) => set('active', value)} label={tr(m.fieldActive)} />
        ) : (
          <Field label={tr(m.fieldPackCost)} hint={tr(m.fieldPackCostHint)} error={packCostUnreadable ? tr(m.packCostUnreadable) : undefined} className="sm:max-w-xs">
            <MoneyInput value={form.packCost} onChange={(value) => set('packCost', value)} onUnreadableChange={setPackCostUnreadable} />
          </Field>
        )}
      </form>
    </Modal>
  );
}
