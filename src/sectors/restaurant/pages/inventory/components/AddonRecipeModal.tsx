/**
 * Recipe of one modifier option (a paid add-on, a milk swap): what choosing it adds to the portion or takes
 * out of it. The recipe belongs to the option, so it applies to every dish that offers the group.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { ratioPct } from '@/core/money';
import { useVat } from '@/core/settings';
import { Alert, Button, KeyValue, Modal, Money, useToast } from '@/core/ui';
import {
  errorMessage,
  ingredientCost,
  inventoryRows,
  netPrice,
  updateModifierGroup,
  useRestaurant,
  type ModifierGroup,
  type ModifierOption,
  type RestaurantError,
} from '@/sectors/restaurant/data';
import { draftChanged, draftLines, draftProblems, toDraft, type DraftLine } from '../lib';
import { COUNTS, m } from '../messages';
import { countText } from './common';
import { RecipeLinesEditor } from './RecipeLinesEditor';

export interface AddonRecipeModalProps {
  group: ModifierGroup;
  option: ModifierOption;
  /** Whether the dish it was opened from is vatable (for the net add-on price). */
  vatable: boolean;
  onClose: () => void;
}

export function AddonRecipeModal({ group, option, vatable, onClose }: AddonRecipeModalProps) {
  const { tr, L, lang, pct } = useI18n();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useRestaurant();
  const rows = useMemo(() => inventoryRows(data), [data]);
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const stored = option.recipe ?? [];
  const [draft, setDraft] = useState<DraftLine[]>(() => toDraft(stored));
  const [showProblems, setShowProblems] = useState(false);
  const [error, setError] = useState<RestaurantError | null>(null);

  const problems = draftProblems(draft, true);
  const lines = draftLines(draft, true);
  const cost = lines.reduce((sum, line) => sum + ingredientCost(line.qty, byId.get(line.ingredientId)?.costMilli ?? 0), 0);
  const priceNet = netPrice(option.price, vatable, vat);
  const dishes = data.items.filter((item) => item.active !== false && item.modifierGroupIds.includes(group.id)).length;
  const changed = draftChanged(draft, stored);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (problems.size > 0) {
      setShowProblems(true);
      return;
    }
    const result = updateModifierGroup(group.id, {
      options: group.options.map((o) => {
        const { recipe: _previous, ...rest } = o;
        const recipe = o.id === option.id ? lines : o.recipe;
        return recipe && recipe.length > 0 ? { ...rest, recipe } : rest;
      }),
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.success(tr(m.addonSaved));
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={tr(m.addonEditorTitle, { name: L(option) })}
      description={tr(m.addonSharedWith, { group: L(group), dishes: countText(dishes, COUNTS.dishes, lang) })}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button variant="primary" type="submit" form={formId} disabled={!changed} data-testid="addon-save">
            {tr(m.saveAddon)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-ink-2">{tr(m.addonEditorBody)}</p>
        {error ? <Alert tone="bad">{tr(errorMessage(error))}</Alert> : null}
        <RecipeLinesEditor lines={draft} onChange={setDraft} ingredients={rows} allowNegative showProblems={showProblems} />
        <KeyValue
          columns={1}
          dense
          className="rounded-lg border border-line bg-canvas px-4 py-1"
          items={[
            { label: tr(m.addonNetCost), value: <Money value={cost} strong /> },
            { label: tr(m.addonPrice), value: option.price > 0 ? <Money value={priceNet} /> : tr(m.addonFree) },
            ...(option.price > 0 && priceNet > 0
              ? [{ label: tr(m.foodCostMeter), value: <span className="num">{pct(Math.max(0, ratioPct(cost, priceNet)), 1)}</span> }]
              : []),
          ]}
        />
      </form>
    </Modal>
  );
}
