/**
 * The ingredient lines of a recipe: ingredient, quantity in its base unit (grams, millilitres, units), the
 * line's cost at the current average cost and its share of the recipe. Used for dish recipes and add-on recipes.
 */
import { useMemo } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { ratioPct } from '@/core/money';
import { Button, cn, Combobox, IconButton, Money, NumberInput } from '@/core/ui';
import { INGREDIENT_UNIT_LABELS, ingredientCost, type InventoryRow } from '@/sectors/restaurant/data';
import { draftKey, draftProblems, type DraftLine, type DraftProblem } from '../lib';
import { m } from '../messages';
import { unitCostString } from './common';

export interface RecipeLinesEditorProps {
  lines: readonly DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  /** Every ingredient of the branch with its cost rate (`inventoryRows`). */
  ingredients: readonly InventoryRow[];
  /** Add-on recipes may take an ingredient out with a negative quantity. */
  allowNegative?: boolean;
  /** Show the lines without controls. */
  readOnly?: boolean;
  /** Show problems on rows that are not complete yet. */
  showProblems?: boolean;
}

export function RecipeLinesEditor({ lines, onChange, ingredients, allowNegative = false, readOnly = false, showProblems = false }: RecipeLinesEditorProps) {
  const { tr, L, lang, pct } = useI18n();
  const byId = useMemo(() => new Map(ingredients.map((row) => [row.id, row])), [ingredients]);
  const problems = useMemo(() => draftProblems(lines, allowNegative), [lines, allowNegative]);
  const used = useMemo(() => new Set(lines.map((line) => line.ingredientId).filter((id): id is string => !!id)), [lines]);

  const costOf = (line: DraftLine): number | null => {
    const row = line.ingredientId ? byId.get(line.ingredientId) : undefined;
    return row && line.qty !== null && Number.isFinite(line.qty) ? ingredientCost(line.qty, row.costMilli) : null;
  };
  const total = lines.reduce((sum, line) => sum + Math.max(0, costOf(line) ?? 0), 0);

  const patch = (key: string, change: Partial<DraftLine>) => onChange(lines.map((line) => (line.key === key ? { ...line, ...change } : line)));
  const remove = (key: string) => onChange(lines.filter((line) => line.key !== key));
  const add = () => onChange([...lines, { key: draftKey(), ingredientId: null, qty: null }]);

  const problemText = (problem: DraftProblem | undefined): string | null =>
    problem === 'ingredient' ? tr(m.problemIngredient) : problem === 'duplicate' ? tr(m.problemDuplicate) : problem === 'qty' ? tr(allowNegative ? m.problemQtyNonZero : m.problemQty) : null;

  const optionsFor = (line: DraftLine) =>
    ingredients
      .filter((row) => row.active || row.id === line.ingredientId)
      .map((row) => ({
        value: row.id,
        label: L(row),
        hint: unitCostString(row.costMilli, row.unit, lang),
        disabled: row.id !== line.ingredientId && used.has(row.id),
      }));

  return (
    <div className="min-w-0">
      {lines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-5 text-center text-sm text-ink-2">{tr(m.emptyRecipe)}</p>
      ) : (
        <div role="table" aria-label={tr(m.ingredientLines)} className="rounded-lg border border-line">
          <div role="row" className="hidden grid-cols-[minmax(0,1fr)_9.5rem_6rem_4.5rem_2.25rem] items-center gap-3 border-b border-line bg-canvas px-3 py-2 text-xs font-semibold text-ink-2 sm:grid">
            <span role="columnheader">{tr(m.colIngredient)}</span>
            <span role="columnheader">{tr(m.colQtyPerPortion)}</span>
            <span role="columnheader" className="ltr:text-end rtl:text-start">
              {tr(m.colLineCost)}
            </span>
            <span role="columnheader" className="ltr:text-end rtl:text-start">
              {tr(m.colShare)}
            </span>
            <span role="columnheader" className="sr-only">
              {tr(common.remove)}
            </span>
          </div>
          {lines.map((line, index) => {
            const row = line.ingredientId ? byId.get(line.ingredientId) : undefined;
            const cost = costOf(line);
            const problem = showProblems ? problems.get(line.key) : undefined;
            const n = index + 1;
            return (
              <div key={line.key} role="row" className={cn('border-b border-line px-3 py-2.5 last:border-b-0', problem && 'bg-bad-soft/30')}>
                <div className="grid grid-cols-[minmax(0,1fr)_2.25rem] items-center gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_9.5rem_6rem_4.5rem_2.25rem]">
                  <div role="cell" className="col-span-2 min-w-0 sm:col-span-1">
                    {readOnly ? (
                      <span className="text-sm text-ink">{row ? L(row) : '—'}</span>
                    ) : (
                      <Combobox
                        options={optionsFor(line)}
                        value={line.ingredientId}
                        onChange={(value) => patch(line.key, { ingredientId: value })}
                        placeholder={tr(m.chooseIngredient)}
                        aria-label={tr(m.ingredientOf, { n })}
                        invalid={problem === 'ingredient' || problem === 'duplicate'}
                      />
                    )}
                  </div>
                  <div role="cell" className="min-w-0">
                    {readOnly ? (
                      <span className="text-sm">
                        <span className="num">{line.qty ?? '—'}</span> {row ? tr(INGREDIENT_UNIT_LABELS[row.unit]) : ''}
                      </span>
                    ) : (
                      <NumberInput
                        value={line.qty}
                        onChange={(value) => patch(line.key, { qty: value })}
                        min={allowNegative ? undefined : 0}
                        decimals={3}
                        suffix={row ? tr(INGREDIENT_UNIT_LABELS[row.unit]) : undefined}
                        aria-label={tr(m.qtyOf, { n })}
                        invalid={problem === 'qty'}
                      />
                    )}
                  </div>
                  <div role="cell" className="hidden text-sm ltr:text-end rtl:text-start sm:block">
                    {cost === null ? <span className="text-ink-3">—</span> : <Money value={cost} plain />}
                  </div>
                  <div role="cell" className="hidden text-sm text-ink-2 ltr:text-end rtl:text-start sm:block">
                    {cost === null || cost <= 0 || total <= 0 ? <span className="text-ink-3">—</span> : <span className="num">{pct(ratioPct(cost, total), 0)}</span>}
                  </div>
                  <div role="cell" className="justify-self-end">
                    {readOnly ? null : <IconButton icon={Trash2} label={tr(m.removeLine, { n })} onClick={() => remove(line.key)} />}
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-[13px] sm:hidden">
                  <span className="text-ink-2">{tr(m.colLineCost)}</span>
                  <span>{cost === null ? <span className="text-ink-3">—</span> : <Money value={cost} />}</span>
                </div>
                {problem ? <p className="mt-1 text-[13px] font-medium text-bad">{problemText(problem)}</p> : null}
              </div>
            );
          })}
        </div>
      )}
      {readOnly ? null : (
        <Button icon={Plus} onClick={add} className="mt-3">
          {tr(m.addIngredientLine)}
        </Button>
      )}
    </div>
  );
}
