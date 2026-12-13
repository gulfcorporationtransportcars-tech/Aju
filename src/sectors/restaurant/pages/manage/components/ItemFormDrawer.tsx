/**
 * Add, edit or duplicate a menu item: bilingual name and description, the price or the portion sizes with their
 * prices, the station and prep-time target, the VAT flag, the modifier groups and whether it is on sale.
 *
 * A duplicate is saved as a new item; its recipe (and the recipe of each copied size) is copied with it, so the
 * new item deducts stock from its first sale.
 */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ChefHat, Coffee, CookingPot, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { uid } from '@/core/lib/ids';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import { Alert, BilingualInput, Button, Checkbox, Drawer, Field, IconButton, Input, LinkButton, MoneyInput, NumberInput, SegmentedControl, Select, Switch, useToast } from '@/core/ui';
import {
  STATION_LABELS,
  addMenuItem,
  errorMessage,
  resolveSize,
  setRecipe,
  updateMenuItem,
  useRestaurant,
  type MenuItem,
  type MenuItemError,
  type Recipe,
  type Station,
} from '@/sectors/restaurant/data';
import {
  defaultSizeOf,
  duplicateDraft,
  emptySize,
  itemDraftOf,
  itemInputOf,
  itemProblems,
  newItemDraft,
  priceViews,
  type ItemDraft,
  type ItemField,
  type SizeDraft,
} from '../lib';
import { m, menu } from '../messages';
import { GroupRule } from './menuBits';

const FORM_ID = 'menu-item-form';

export type ItemFormMode = { kind: 'add'; categoryId: string | null } | { kind: 'edit'; item: MenuItem } | { kind: 'duplicate'; item: MenuItem };

export interface ItemFormDrawerProps {
  /** Give the drawer a `key` per item and mode so each opening starts from its own values. */
  mode: ItemFormMode;
  open: boolean;
  onClose: () => void;
}

/** Copy the recipes of `source` onto its freshly created duplicate. Returns whether anything was copied. */
function copyRecipes(source: MenuItem, created: MenuItem, sizes: readonly SizeDraft[], recipes: readonly Recipe[]): boolean {
  const of = (sizeId: string | null) => recipes.find((recipe) => recipe.itemId === source.id && recipe.sizeId === sizeId);
  const general = of(null);
  const createdSizes = created.sizes ?? [];
  let copied = false;
  if (createdSizes.length === 0) {
    // Sold in one size now: the general recipe, or else the one of the size the source preselects.
    const recipe = general ?? of(resolveSize(source)?.id ?? null);
    if (recipe) copied = setRecipe(created.id, null, recipe.lines).ok;
    return copied;
  }
  if (general) copied = setRecipe(created.id, null, general.lines).ok;
  sizes.forEach((size, index) => {
    const target = createdSizes[index];
    const recipe = size.sourceId ? of(size.sourceId) : undefined;
    if (target && recipe && setRecipe(created.id, target.id, recipe.lines).ok) copied = true;
  });
  return copied;
}

function FormSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-5 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {hint ? <p className="mt-0.5 text-[13px] text-ink-2">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function ItemFormDrawer({ mode, open, onClose }: ItemFormDrawerProps) {
  const { tr, L, lang, amount } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const vat = useVat();
  const categories = useRestaurant((state) => state.categories);
  const groups = useRestaurant((state) => state.modifierGroups);
  const recipes = useRestaurant((state) => state.recipes);
  const items = useRestaurant((state) => state.items);
  const sortedCategories = useMemo(() => [...categories].sort((a, b) => a.sortOrder - b.sortOrder), [categories]);

  const [draft, setDraft] = useState<ItemDraft>(() => {
    if (mode.kind === 'edit') return itemDraftOf(mode.item);
    if (mode.kind === 'duplicate') return duplicateDraft(mode.item);
    return newItemDraft(sortedCategories.find((category) => category.id === mode.categoryId) ?? sortedCategories[0]);
  });
  const [touched, setTouched] = useState<ReadonlySet<ItemField>>(new Set());
  const [unreadable, setUnreadable] = useState<ReadonlySet<string>>(new Set());
  const [copyRecipe, setCopyRecipe] = useState(true);
  const [refusal, setRefusal] = useState<MenuItemError | null>(null);

  const source = mode.kind === 'add' ? null : mode.item;
  // Two items with the same name confuse the till and the reports: warn, without refusing (a seasonal twin is legitimate).
  const namesake = useMemo(() => {
    const same = (a: string, b: string) => a.trim() !== '' && a.trim().toLowerCase() === b.trim().toLowerCase();
    const editingId = mode.kind === 'edit' ? mode.item.id : null;
    return items.find((item) => item.id !== editingId && item.active !== false && (same(draft.name.en, item.name_en) || same(draft.name.ar, item.name_ar))) ?? null;
  }, [items, mode, draft.name.en, draft.name.ar]);
  const sourceHasRecipe = !!source && recipes.some((recipe) => recipe.itemId === source.id);
  const problems = itemProblems(draft);
  const invalid = Object.keys(problems).length > 0 || unreadable.size > 0;
  const shown = (field: ItemField) => (touched.has(field) ? problems[field] : undefined);
  const vatMode = { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, menuPricesIncludeVat: vat.menuPricesIncludeVat };

  const change = (patch: Partial<ItemDraft>, field?: ItemField) => {
    setDraft((current) => ({ ...current, ...patch }));
    if (field) setTouched((current) => new Set(current).add(field));
    setRefusal(null);
  };
  const markUnreadable = (key: string, value: boolean) =>
    setUnreadable((current) => {
      if (current.has(key) === value) return current;
      const next = new Set(current);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });

  const changeCategory = (categoryId: string) => {
    const category = categories.find((candidate) => candidate.id === categoryId);
    // A moved item goes to its new category's station, as the store would route it.
    change({ categoryId, ...(category ? { station: category.station } : {}) }, 'categoryId');
  };
  const changeSize = (key: string, patch: Partial<SizeDraft>) => change({ sizes: draft.sizes.map((size) => (size.key === key ? { ...size, ...patch } : size)) }, 'sizes');
  const addSize = () => {
    const size = emptySize();
    // The first size takes over the price the item was sold at.
    const first = draft.sizes.length === 0 ? { ...size, price: draft.price } : size;
    change({ sizes: [...draft.sizes, first], defaultSizeKey: draft.defaultSizeKey ?? first.key });
  };
  const removeSize = (key: string) => {
    const sizes = draft.sizes.filter((size) => size.key !== key);
    const removed = draft.sizes.find((size) => size.key === key);
    markUnreadable(key, false);
    change(
      {
        sizes,
        defaultSizeKey: sizes.some((size) => size.key === draft.defaultSizeKey) ? draft.defaultSizeKey : (sizes[0]?.key ?? null),
        // Back to one size: keep the price of the last size that was removed.
        ...(sizes.length === 0 && removed?.price != null ? { price: removed.price } : {}),
      },
      'sizes',
    );
  };
  const toggleGroup = (groupId: string, on: boolean) =>
    change({ modifierGroupIds: on ? [...draft.modifierGroupIds, groupId] : draft.modifierGroupIds.filter((id) => id !== groupId) });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid) return;
    const input = itemInputOf(draft, () => uid('sz'));
    const result = mode.kind === 'edit' ? updateMenuItem(mode.item.id, input) : addMenuItem(input);
    if (!result.ok) return setRefusal(result.error);
    const name = L(result.value);
    if (mode.kind === 'edit') {
      toast.success(tr(menu.itemSaved, { name }));
    } else if (mode.kind === 'duplicate') {
      const copied = copyRecipe && sourceHasRecipe ? copyRecipes(mode.item, result.value, draft.sizes, recipes) : false;
      toast.success(tr(menu.itemDuplicated, { name }), { description: tr(copied ? menu.recipeCopied : menu.recipeAfterSave) });
    } else {
      toast.success(tr(menu.itemAdded, { name }), { description: tr(menu.recipeAfterSave) });
    }
    onClose();
  };

  const priceHint = (price: Baisa | null): string | undefined => {
    if (price === null) return undefined;
    const views = priceViews(price, draft.vatable, vatMode);
    if (views.other === null) return tr(menu.priceNoVat);
    return tr(views.otherKind === 'excl' ? menu.priceListedIncl : menu.priceListedExcl, { other: amount(views.other) });
  };
  const sizeNote = (price: Baisa | null): string | null => {
    if (price === null) return null;
    const views = priceViews(price, draft.vatable, vatMode);
    return views.other === null ? null : `${amount(views.other)} ${tr(views.otherKind === 'excl' ? m.exclVat : m.inclVat)}`;
  };
  const sizeLabel = (size: SizeDraft, index: number) => (lang === 'ar' ? size.name.ar || size.name.en : size.name.en || size.name.ar).trim() || tr(menu.sizeUnnamed, { n: index + 1 });
  const preferred = defaultSizeOf(draft);

  const title =
    mode.kind === 'add' ? tr(menu.itemAddTitle) : tr(mode.kind === 'edit' ? menu.itemEditTitle : menu.itemDuplicateTitle, { name: L(mode.item) });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="xl"
      title={title}
      description={mode.kind === 'duplicate' ? tr(menu.itemDuplicateHint) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="item-save">
            {tr(menu.saveItem)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-5">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

        <FormSection title={tr(menu.sectionBasics)}>
          <Field label={tr(menu.itemCategory)} required error={shown('categoryId') ? tr(menu.categoryRequired) : undefined} className="max-w-sm">
            <Select
              name="categoryId"
              value={draft.categoryId}
              onChange={changeCategory}
              options={sortedCategories.map((category) => ({ value: category.id, label: category.active ? L(category) : `${L(category)} (${tr(menu.hidden)})` }))}
            />
          </Field>
          <BilingualInput
            label={tr(menu.itemName)}
            value={draft.name}
            onChange={(name) => change({ name }, 'name')}
            required="either"
            error={shown('name') ? tr(menu.nameRequired) : undefined}
          />
          {namesake ? (
            <p className="-mt-2 flex items-start gap-1.5 text-[13px] text-warn" data-testid="item-namesake">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {tr(menu.namesake, {
                  name: L(namesake),
                  category: L(categories.find((category) => category.id === namesake.categoryId)) || '—',
                })}
              </span>
            </p>
          ) : null}
          <BilingualInput label={tr(menu.itemDescription)} value={draft.description} onChange={(description) => change({ description })} multiline hint={tr(menu.itemDescriptionHint)} />
        </FormSection>

        <FormSection title={tr(menu.sectionPrice)} hint={tr(menu.sizesHint)}>
          {draft.sizes.length === 0 ? (
            <Field
              label={tr(menu.basePrice)}
              required
              className="max-w-xs"
              hint={priceHint(draft.price)}
              error={unreadable.has('price') ? tr(m.unreadableAmount) : shown('price') ? tr(menu.priceRequired) : undefined}
            >
              <MoneyInput name="price" value={draft.price} onChange={(price) => change({ price }, 'price')} onUnreadableChange={(value) => markUnreadable('price', value)} />
            </Field>
          ) : (
            <div className="flex flex-col gap-3" data-testid="item-sizes">
              <p className="text-[13px] text-ink-2">{tr(menu.sizesReplacePrice)}</p>
              <ul className="flex flex-col gap-3">
                {draft.sizes.map((size, index) => {
                  const n = index + 1;
                  const inputs = [
                    <Input
                      key="ar"
                      dir="rtl"
                      lang="ar"
                      value={size.name.ar}
                      onChange={(event) => changeSize(size.key, { name: { ...size.name, ar: event.target.value } })}
                      aria-label={tr(menu.sizeNameAr, { n })}
                      placeholder={tr(menu.sizeArPlaceholder)}
                      maxLength={40}
                    />,
                    <Input
                      key="en"
                      dir="ltr"
                      lang="en"
                      value={size.name.en}
                      onChange={(event) => changeSize(size.key, { name: { ...size.name, en: event.target.value } })}
                      aria-label={tr(menu.sizeNameEn, { n })}
                      placeholder={tr(menu.sizeEnPlaceholder)}
                      maxLength={40}
                    />,
                  ];
                  const note = sizeNote(size.price);
                  return (
                    <li key={size.key} className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9.5rem_auto]">
                      {lang === 'ar' ? inputs : [inputs[1], inputs[0]]}
                      <div className="min-w-0">
                        <MoneyInput
                          value={size.price}
                          onChange={(price) => changeSize(size.key, { price })}
                          onUnreadableChange={(value) => markUnreadable(size.key, value)}
                          aria-label={tr(menu.sizePrice, { n })}
                          invalid={unreadable.has(size.key)}
                        />
                        {note ? <p className="num mt-1 text-xs text-ink-2">{note}</p> : null}
                      </div>
                      <IconButton icon={Trash2} label={tr(menu.removeSize, { n })} onClick={() => removeSize(size.key)} className="justify-self-end" />
                    </li>
                  );
                })}
              </ul>
              {unreadable.size > 0 ? <p className="text-[13px] font-medium text-bad">{tr(m.unreadableAmount)}</p> : null}
              {shown('sizes') ? <p className="text-[13px] font-medium text-bad">{tr(menu.sizesInvalid)}</p> : null}
              {draft.sizes.length > 1 ? (
                <Field label={tr(menu.defaultSize)} className="max-w-xs">
                  <Select
                    value={preferred?.key ?? ''}
                    onChange={(key) => change({ defaultSizeKey: key })}
                    options={draft.sizes.map((size, index) => ({ value: size.key, label: sizeLabel(size, index) }))}
                  />
                </Field>
              ) : null}
            </div>
          )}
          <div>
            <Button icon={Plus} size="sm" onClick={addSize} data-testid="item-add-size">
              {tr(menu.addSize)}
            </Button>
          </div>
          <div>
            <Switch checked={draft.vatable} onChange={(vatable) => change({ vatable })} label={<span className="font-medium">{tr(menu.vatApplies)}</span>} />
            <p className="ms-[52px] mt-1 text-[13px] text-ink-2">{tr(menu.vatAppliesHint)}</p>
          </div>
        </FormSection>

        <FormSection title={tr(menu.sectionKitchen)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(menu.station)}>
              <SegmentedControl<Station>
                label={tr(menu.station)}
                value={draft.station}
                onChange={(station) => change({ station })}
                options={[
                  { value: 'kitchen', label: tr(STATION_LABELS.kitchen), icon: ChefHat },
                  { value: 'barista', label: tr(STATION_LABELS.barista), icon: Coffee },
                ]}
              />
            </Field>
            <Field label={tr(menu.prepMinutes)} required hint={tr(menu.prepMinutesHint)} error={shown('prepMinutes') ? tr(menu.prepInvalid) : undefined} className="max-w-48">
              <NumberInput name="prepMinutes" value={draft.prepMinutes} onChange={(prepMinutes) => change({ prepMinutes }, 'prepMinutes')} min={0} max={240} suffix={tr(menu.minutesSuffix)} />
            </Field>
          </div>
        </FormSection>

        <FormSection title={tr(menu.sectionModifiers)} hint={tr(menu.modifiersHint)}>
          {groups.length === 0 ? (
            <p className="text-sm text-ink-2">{tr(menu.modifiersNone)}</p>
          ) : (
            <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2" data-testid="item-groups">
              {groups.map((group) => (
                <li key={group.id}>
                  <Checkbox
                    checked={draft.modifierGroupIds.includes(group.id)}
                    onChange={(on) => toggleGroup(group.id, on)}
                    label={
                      <span className="flex flex-col">
                        <span className="font-medium">{L(group)}</span>
                        <span className="text-[13px] text-ink-2">
                          <GroupRule group={group} plain />
                        </span>
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </FormSection>

        <FormSection title={tr(menu.sectionSelling)}>
          <div>
            <Switch checked={draft.available} onChange={(available) => change({ available })} label={<span className="font-medium">{tr(menu.availableOnPos)}</span>} />
            <p className="ms-[52px] mt-1 text-[13px] text-ink-2">{tr(menu.availableOnPosHint)}</p>
          </div>
          {mode.kind === 'duplicate' && sourceHasRecipe ? (
            <div>
              <Checkbox checked={copyRecipe} onChange={setCopyRecipe} label={<span className="font-medium">{tr(menu.copyRecipe)}</span>} />
              <p className="ms-[28px] mt-1 text-[13px] text-ink-2">{tr(menu.copyRecipeHint)}</p>
            </div>
          ) : null}
          {mode.kind === 'edit' ? (
            <div>
              <LinkButton to={path(`recipes?item=${mode.item.id}`)} icon={CookingPot} size="sm">
                {tr(menu.recipeLink)}
              </LinkButton>
            </div>
          ) : mode.kind === 'duplicate' && sourceHasRecipe ? null : (
            <p className="text-[13px] text-ink-2">{tr(menu.recipeAfterSave)}</p>
          )}
        </FormSection>
      </form>
    </Drawer>
  );
}
