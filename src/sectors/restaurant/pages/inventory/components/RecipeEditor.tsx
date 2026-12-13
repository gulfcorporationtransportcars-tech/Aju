/**
 * Recipe editor of one dish, in a drawer: the ingredient lines of each portion size, the live cost, food-cost
 * percentage and margin at the current price, the price that would give a 30% food cost, how many portions the
 * stock on hand can make, and the add-on recipes of the dish's modifier groups.
 *
 * Saving stores the recipe every sale deducts from stock. Only the manager can save; the chef reads.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, PackageCheck, PackageX, Pencil, Save, SearchX, Tag, Trash2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Meter } from '@/core/charts';
import { useVat } from '@/core/settings';
import { Alert, Badge, Button, ConfirmDialog, Drawer, DropdownMenu, EmptyState, IconButton, KeyValue, Money, Tabs, useToast } from '@/core/ui';
import {
  FOOD_COST_TARGET_PCT,
  STATION_LABELS,
  costLookup,
  errorMessage,
  findRecipe,
  ingredientCost,
  inventoryRows,
  netPrice,
  setRecipe,
  useRestaurant,
  type MenuItem,
  type ModifierGroup,
  type ModifierOption,
  type RecipeLine,
} from '@/sectors/restaurant/data';
import { costingOf, draftChanged, draftLines, draftProblems, pctText, portionsFromStock, priceForFoodCost, rateText, toDraft, type DraftLine } from '../lib';
import { COUNTS, m } from '../messages';
import { AddonRecipeModal } from './AddonRecipeModal';
import { countText, Qty, qtyString, Section } from './common';
import { RecipeLinesEditor } from './RecipeLinesEditor';

/** The food cost the price hint aims for. */
const HINT_TARGET_PCT = 30;

export interface RecipeEditorProps {
  /** Menu item id from the address (`?item=`), or `null` when the editor is closed. */
  itemId: string | null;
  /** Portion size to open on (`?size=`). */
  sizeId: string | null;
  /** May change the dish's recipe (`RESTAURANT_ROLES.recipes`). */
  canEdit: boolean;
  /** May change add-on recipes, which are part of the modifier groups (`RESTAURANT_ROLES.menu`). Defaults to `canEdit`. */
  canEditAddons?: boolean;
  onClose: () => void;
  /** Called when the cook switches to another size, so the address follows. */
  onSizeChange: (sizeId: string | null) => void;
}

export function RecipeEditor({ itemId, sizeId, canEdit, canEditAddons = canEdit, onClose, onSizeChange }: RecipeEditorProps) {
  const { tr, L } = useI18n();
  const item = useRestaurant((s) => (itemId ? s.items.find((i) => i.id === itemId) : undefined));
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<{ kind: 'close' } | { kind: 'size'; sizeId: string | null } | null>(null);
  /** The drawer's pinned action row; the recipe body (which owns the draft) renders its buttons into it. */
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);

  const sizes = item?.sizes ?? [];
  const activeSize = sizes.length > 0 ? (sizes.find((s) => s.id === sizeId) ?? sizes.find((s) => s.id === item?.defaultSizeId) ?? sizes[0]!) : undefined;

  const requestClose = () => {
    if (dirty) setPending({ kind: 'close' });
    else onClose();
  };
  const requestSize = (next: string) => {
    if (next === activeSize?.id) return;
    if (dirty) setPending({ kind: 'size', sizeId: next });
    else onSizeChange(next);
  };
  const confirmDiscard = () => {
    const action = pending;
    setPending(null);
    setDirty(false);
    if (!action) return;
    if (action.kind === 'close') onClose();
    else onSizeChange(action.sizeId);
  };

  const open = itemId !== null;
  return (
    <>
      <Drawer
        open={open}
        onClose={requestClose}
        width="xl"
        title={item ? tr(m.editorTitle, { name: L(item) }) : tr(m.editorNotFoundTitle)}
        description={item ? <ItemFacts item={item} /> : undefined}
        footer={item && canEdit ? <div ref={setFooterSlot} className="contents" /> : undefined}
      >
        {!item ? (
          <EmptyState icon={SearchX} title={tr(m.editorNotFoundTitle)} description={tr(m.editorNotFoundBody)} />
        ) : (
          <div className="flex flex-col gap-6">
            {!canEdit ? <Alert tone="info">{tr(m.readOnlyRecipes)}</Alert> : null}
            {sizes.length > 0 && activeSize ? (
              <Tabs
                label={tr(m.sizeTabs)}
                variant="pills"
                value={activeSize.id}
                onChange={requestSize}
                tabs={sizes.map((size) => ({ id: size.id, label: L(size), testId: `recipe-size-${size.id}` }))}
              />
            ) : null}
            <RecipeBody
              // A fresh editor for every dish and size: the draft never leaks from one recipe into another.
              key={`${item.id}:${activeSize?.id ?? ''}`}
              item={item}
              sizeId={activeSize?.id ?? null}
              canEdit={canEdit}
              onDirtyChange={setDirty}
              onCancel={requestClose}
              footerSlot={footerSlot}
            />
            <AddonSection item={item} canEdit={canEditAddons} explainReadOnly={canEdit && !canEditAddons} />
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={pending !== null}
        title={tr(m.discardTitle)}
        message={tr(m.discardBody)}
        confirmLabel={tr(m.discard)}
        cancelLabel={tr(m.keepEditing)}
        tone="danger"
        onConfirm={confirmDiscard}
        onCancel={() => setPending(null)}
      />
    </>
  );
}

/** Category, station and off-menu state of the dish under the drawer title. */
function ItemFacts({ item }: { item: MenuItem }) {
  const { tr, L } = useI18n();
  const category = useRestaurant((s) => s.categories.find((c) => c.id === item.categoryId));
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{category ? L(category) : ''}</span>
      <Badge size="sm">{tr(STATION_LABELS[item.station])}</Badge>
      {item.active === false ? (
        <Badge size="sm" tone="warn">
          {tr(m.offMenu)}
        </Badge>
      ) : null}
    </span>
  );
}

/* ---------------------------------- recipe --------------------------------- */

interface RecipeBodyProps {
  item: MenuItem;
  sizeId: string | null;
  canEdit: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onCancel: () => void;
  /** Where the save row goes (the drawer's footer). */
  footerSlot: HTMLElement | null;
}

function RecipeBody({ item, sizeId, canEdit, onDirtyChange, onCancel, footerSlot }: RecipeBodyProps) {
  const { tr, L, lang, pct, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const data = useRestaurant();
  const rows = useMemo(() => inventoryRows(data), [data]);
  const stock = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const costOf = useMemo(() => costLookup(data, data.activeBranchId), [data]);

  const recipe = useMemo(() => findRecipe(data.recipes, item.id, sizeId), [data.recipes, item.id, sizeId]);
  const stored: readonly RecipeLine[] = recipe?.lines ?? NO_LINES;
  /** The size has no recipe of its own and falls back on the dish's general recipe. */
  const inherited = sizeId !== null && !!recipe && recipe.sizeId === null;
  /** Other sizes that fall back on the same general recipe: a change here must not change theirs. */
  const sharesGeneral = inherited && (item.sizes ?? []).some((s) => s.id !== sizeId && findRecipe(data.recipes, item.id, s.id)?.sizeId === null);
  /** Where the recipe is saved: the general recipe when this size is the only one using it, else the size's own. */
  const saveSizeId = inherited && !sharesGeneral ? null : sizeId;
  const [draft, setDraft] = useState<DraftLine[]>(() => toDraft(stored));
  const [showProblems, setShowProblems] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const size = sizeId ? item.sizes?.find((s) => s.id === sizeId) : undefined;
  const price = size ? size.price : item.price;
  const changed = draftChanged(draft, stored);
  const problems = draftProblems(draft);
  const lines = draftLines(draft);
  const figures = costingOf(lines, costOf, price, item.vatable, vat);
  const hint = priceForFoodCost(figures.cost, HINT_TARGET_PCT, item.vatable, vat);
  const portions = portionsFromStock(lines, stock);
  const limiting = portions ? stock.get(portions.limitingId) : undefined;
  const pricesInclusive = vat.vatEnabled && vat.menuPricesIncludeVat && item.vatable;
  const otherSizes = (item.sizes ?? []).filter((s) => s.id !== sizeId && findRecipe(data.recipes, item.id, s.id));

  const update = (next: DraftLine[]) => {
    setDraft(next);
    onDirtyChange(draftChanged(next, stored));
  };

  const save = (toSave: readonly RecipeLine[]) => {
    const result = setRecipe(item.id, saveSizeId, toSave);
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    setShowProblems(false);
    onDirtyChange(false);
    if (result.value) {
      setDraft(toDraft(result.value.lines));
      toast.success(tr(m.recipeSaved), { description: tr(m.recipeSavedBody, { name: L(item) }) });
    } else {
      setDraft([]);
      toast.success(tr(m.recipeRemoved), { description: tr(m.recipeRemovedBody, { name: L(item) }) });
    }
  };

  const onSave = () => {
    if (problems.size > 0) {
      setShowProblems(true);
      return;
    }
    if (draft.length === 0) setConfirmRemove(true);
    else save(lines);
  };

  const meterTone = lines.length === 0 ? 'accent' : figures.foodCostPct > FOOD_COST_TARGET_PCT ? 'bad' : figures.foodCostPct > HINT_TARGET_PCT ? 'warn' : 'good';
  const removing = draft.length === 0 && stored.length > 0 && !sharesGeneral;
  const canSave = canEdit && changed && draft.length > 0;

  return (
    <>
      <Section
        title={tr(m.ingredientLines)}
        actions={
          canEdit && otherSizes.length > 0 ? (
            <DropdownMenu
              label={tr(m.copyFrom)}
              align="end"
              trigger={
                <Button size="sm" icon={Copy}>
                  {tr(m.copyFrom)}
                </Button>
              }
              items={otherSizes.map((other) => ({
                id: other.id,
                label: tr(m.copyFromSize, { size: L(other) }),
                onSelect: () => update(toDraft(findRecipe(data.recipes, item.id, other.id)?.lines ?? [])),
              }))}
            />
          ) : undefined
        }
      >
        {sharesGeneral ? (
          <Alert tone="info" className="mb-3">
            {tr(m.inheritsGeneral)}
          </Alert>
        ) : null}
        <RecipeLinesEditor lines={draft} onChange={update} ingredients={rows} readOnly={!canEdit} showProblems={showProblems} />
      </Section>

      <Section title={tr(m.totalsHeading)}>
        <div className="grid gap-4 rounded-lg border border-line bg-canvas p-4 md:grid-cols-2">
          <KeyValue
            columns={1}
            dense
            items={[
              ...(pricesInclusive ? [{ label: tr(m.menuPriceInclVat), value: <Money value={price} /> }] : []),
              { label: tr(pricesInclusive ? m.priceNet : m.menuPrice), value: <Money value={figures.priceNet} /> },
              { label: tr(m.recipeCost), value: <Money value={figures.cost} strong /> },
              {
                label: tr(m.grossMargin),
                value: (
                  <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
                    <Money value={figures.margin} strong />
                    <span className="num text-[13px] text-ink-2">{pct(figures.marginPct, 1)}</span>
                  </span>
                ),
              },
            ]}
          />
          <div className="flex flex-col gap-3">
            <Meter
              label={tr(m.foodCostMeter)}
              value={figures.foodCostPct}
              max={60}
              target={FOOD_COST_TARGET_PCT}
              valueLabel={pct(figures.foodCostPct, 1)}
              targetLabel={pct(FOOD_COST_TARGET_PCT, 0)}
              tone={meterTone}
            />
            <div className="flex items-start gap-2 text-[13px] text-ink-2" data-testid="recipe-price-hint">
              <Tag className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <p>
                <span className="font-medium text-ink">{tr(m.priceHintTitle, { pct: rateText(HINT_TARGET_PCT) })}</span>
                <br />
                {!hint
                  ? tr(m.priceHintNoCost, { pct: rateText(HINT_TARGET_PCT) })
                  : hint.price <= price
                    ? tr(m.priceHintAlready, { pct: rateText(HINT_TARGET_PCT) })
                    : tr(m.priceHintBody, { price: money(hint.price), pct: pctText(hint.foodCostPct, 1) })}
              </p>
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-line px-4 py-3 text-sm" data-testid="recipe-portions">
          {portions && portions.portions > 0 ? (
            <PackageCheck className="mt-0.5 size-[18px] shrink-0 text-good" aria-hidden="true" />
          ) : (
            <PackageX className="mt-0.5 size-[18px] shrink-0 text-ink-3" aria-hidden="true" />
          )}
          <p className="min-w-0">
            <span className="font-medium text-ink">{tr(m.portionsHeading)}</span>
            <br />
            <span className="text-ink-2">
              {!portions || !limiting
                ? tr(m.portionsNoRecipe)
                : tr(portions.portions > 0 ? m.portionsBody : m.portionsNone, {
                    portions: countText(portions.portions, COUNTS.portions, lang),
                    ingredient: L(limiting),
                    onHand: qtyString(Math.max(0, limiting.stockQty - limiting.expiredQty), limiting.unit, lang),
                  })}
            </span>
          </p>
        </div>
      </Section>

      {canEdit && footerSlot
        ? createPortal(
            <>
              <span className="me-auto text-[13px] text-ink-2" aria-live="polite">
                {changed ? tr(m.unsaved) : ''}
              </span>
              <Button onClick={onCancel}>{tr(common.close)}</Button>
              {removing ? (
                <Button variant="danger" icon={Trash2} onClick={onSave} data-testid="recipe-save">
                  {tr(m.removeRecipe)}
                </Button>
              ) : (
                <Button variant="primary" icon={Save} onClick={onSave} disabled={!canSave} data-testid="recipe-save">
                  {tr(m.saveRecipe)}
                </Button>
              )}
            </>,
            footerSlot,
          )
        : null}

      <ConfirmDialog
        open={confirmRemove}
        title={tr(m.removeRecipeTitle)}
        message={tr(m.removeRecipeBody, { name: L(item) })}
        confirmLabel={tr(m.removeRecipe)}
        tone="danger"
        onConfirm={() => {
          setConfirmRemove(false);
          save([]);
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </>
  );
}

const NO_LINES: readonly RecipeLine[] = [];

/* ---------------------------------- add-ons -------------------------------- */

function AddonSection({ item, canEdit, explainReadOnly }: { item: MenuItem; canEdit: boolean; explainReadOnly: boolean }) {
  const { tr, L, money } = useI18n();
  const data = useRestaurant();
  const vat = useVat();
  const rows = useMemo(() => inventoryRows(data), [data]);
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const [editing, setEditing] = useState<{ groupId: string; optionId: string } | null>(null);

  const groups = item.modifierGroupIds.map((id) => data.modifierGroups.find((g) => g.id === id)).filter((g): g is ModifierGroup => !!g);
  const editingGroup = editing ? data.modifierGroups.find((g) => g.id === editing.groupId) : undefined;
  const editingOption = editingGroup?.options.find((o) => o.id === editing?.optionId);

  const optionCost = (option: ModifierOption): number => {
    let cost = 0;
    for (const line of option.recipe ?? []) cost += ingredientCost(line.qty, byId.get(line.ingredientId)?.costMilli ?? 0);
    return cost;
  };

  return (
    <Section title={tr(m.addonsHeading)} subtitle={tr(m.addonsBody)}>
      {explainReadOnly && groups.length > 0 ? <p className="mb-2 text-[13px] text-ink-2">{tr(m.readOnlyAddons)}</p> : null}
      {groups.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-4 text-center text-sm text-ink-2">{tr(m.noAddons)}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((group) => (
            <div key={group.id} className="rounded-lg border border-line">
              <p className="border-b border-line bg-canvas px-3 py-2 text-[13px] font-semibold text-ink">{L(group)}</p>
              <ul>
                {group.options.map((option) => {
                  const cost = optionCost(option);
                  const recipe = option.recipe ?? [];
                  return (
                    <li key={option.id} className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-b-0">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-ink">
                          <span className="font-medium">{L(option)}</span>
                          <span className="text-[13px] text-ink-2">{option.price > 0 ? <Money value={netPrice(option.price, item.vatable, vat)} /> : tr(m.addonFree)}</span>
                        </p>
                        <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-ink-2">
                          {recipe.length === 0 ? (
                            <span>{tr(m.addonNoRecipe)}</span>
                          ) : (
                            <>
                              {recipe.map((line) => {
                                const row = byId.get(line.ingredientId);
                                return row ? (
                                  <span key={line.ingredientId} className="whitespace-nowrap">
                                    <Qty value={line.qty} unit={row.unit} signed /> {L(row)}
                                  </span>
                                ) : null;
                              })}
                              <span className="whitespace-nowrap text-ink">{tr(m.addonCost, { cost: money(cost) })}</span>
                            </>
                          )}
                        </p>
                      </div>
                      {canEdit ? (
                        <IconButton
                          icon={Pencil}
                          label={tr(m.editAddon, { name: L(option) })}
                          onClick={() => setEditing({ groupId: group.id, optionId: option.id })}
                          data-testid={`addon-edit-${option.id}`}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      {editingGroup && editingOption ? (
        <AddonRecipeModal
          key={editingOption.id}
          group={editingGroup}
          option={editingOption}
          vatable={item.vatable}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Section>
  );
}
