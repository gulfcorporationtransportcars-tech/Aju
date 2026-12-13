/** Menu rules: categories, items, sizes, modifier groups, availability and recipes. */
import { err, ok, type Result } from '@/core/types';
import type { AvailabilityError, CategoryError, MenuItemError, ModifierGroupError, RecipeError } from '../errors';
import { roundQty } from '../pricing';
import type { Tx } from '../tx';
import {
  STATIONS,
  type CategoryInput,
  type MenuCategory,
  type MenuItem,
  type MenuItemInput,
  type ModifierGroup,
  type ModifierGroupInput,
  type ModifierOption,
  type PortionSize,
  type Recipe,
  type RecipeLine,
} from '../types';
import { isMoney, moneyText, pair, summary } from './shared';

const MAX_PREP_MINUTES = 240;

/* ------------------------------- categories ------------------------------ */

/** Add a menu category. */
export function addCategory(tx: Tx, input: CategoryInput): Result<MenuCategory, CategoryError> {
  if (!tx.can('menu')) return err('forbidden');
  const name = pair(input.name_ar, input.name_en);
  if (!name.en) return err('name_required');
  if (!STATIONS.includes(input.station)) return err('invalid_station');
  const category: MenuCategory = {
    id: tx.id('cat'),
    name_ar: name.ar,
    name_en: name.en,
    station: input.station,
    revenueClass: input.revenueClass ?? (input.station === 'barista' ? 'beverage' : 'food'),
    sortOrder: input.sortOrder ?? Math.max(0, ...tx.data.categories.map((c) => c.sortOrder)) + 1,
    active: input.active ?? true,
  };
  tx.put('categories', category);
  tx.audit(
    'create',
    'menu_category',
    category.id,
    summary('Added menu category {name}', 'إضافة فئة القائمة {name}', { name: { en: category.name_en, ar: category.name_ar } }),
  );
  return ok(category);
}

/** Rename, re-route, re-order or hide a menu category. */
export function updateCategory(tx: Tx, id: string, patch: Partial<CategoryInput>): Result<MenuCategory, CategoryError> {
  if (!tx.can('menu')) return err('forbidden');
  const current = tx.data.categories.find((c) => c.id === id);
  if (!current) return err('category_not_found');
  const name = pair(patch.name_ar ?? current.name_ar, patch.name_en ?? current.name_en);
  if (!name.en) return err('name_required');
  if (patch.station !== undefined && !STATIONS.includes(patch.station)) return err('invalid_station');
  const next: MenuCategory = {
    ...current,
    name_ar: name.ar,
    name_en: name.en,
    station: patch.station ?? current.station,
    revenueClass: patch.revenueClass ?? current.revenueClass,
    sortOrder: patch.sortOrder ?? current.sortOrder,
    active: patch.active ?? current.active,
  };
  tx.put('categories', next);
  tx.audit(
    'update',
    'menu_category',
    next.id,
    summary('Updated menu category {name}', 'تحديث فئة القائمة {name}', { name: { en: next.name_en, ar: next.name_ar } }),
  );
  return ok(next);
}

/* ---------------------------------- items --------------------------------- */

function normaliseItem(tx: Tx, input: MenuItemInput, id: string, fallbackSort: number): Result<MenuItem, MenuItemError> {
  const category = tx.data.categories.find((c) => c.id === input.categoryId);
  if (!category) return err('category_not_found');
  const name = pair(input.name_ar, input.name_en);
  if (!name.en) return err('name_required');
  if (!isMoney(input.price)) return err('invalid_price');
  const description = pair(input.description_ar, input.description_en, 240);

  let sizes: PortionSize[] | undefined;
  if (input.sizes && input.sizes.length > 0) {
    sizes = [];
    const seen = new Set<string>();
    for (const size of input.sizes) {
      const sizeName = pair(size.name_ar, size.name_en, 40);
      if (!sizeName.en || !isMoney(size.price)) return err('invalid_sizes');
      const sizeId = size.id || tx.id('sz');
      if (seen.has(sizeId)) return err('invalid_sizes');
      seen.add(sizeId);
      sizes.push({ id: sizeId, name_ar: sizeName.ar, name_en: sizeName.en, price: size.price });
    }
    if (input.defaultSizeId && !seen.has(input.defaultSizeId)) return err('invalid_sizes');
  }
  const groupIds = Array.from(new Set(input.modifierGroupIds ?? []));
  if (groupIds.some((groupId) => !tx.data.modifierGroups.some((g) => g.id === groupId))) return err('modifier_group_not_found');
  const station = input.station ?? category.station;
  if (!STATIONS.includes(station)) return err('invalid_station');
  const prepMinutes = input.prepMinutes ?? 0;
  if (!Number.isFinite(prepMinutes) || prepMinutes < 0 || prepMinutes > MAX_PREP_MINUTES) return err('invalid_prep_minutes');

  const item: MenuItem = {
    id,
    categoryId: category.id,
    name_ar: name.ar,
    name_en: name.en,
    description_ar: description.ar,
    description_en: description.en,
    price: input.price,
    modifierGroupIds: groupIds,
    station,
    prepMinutes: Math.round(prepMinutes),
    available: input.available ?? true,
    vatable: input.vatable ?? true,
    sortOrder: input.sortOrder ?? fallbackSort,
  };
  if (sizes) {
    item.sizes = sizes;
    if (input.defaultSizeId) item.defaultSizeId = input.defaultSizeId;
  }
  if (input.active === false) item.active = false;
  return ok(item);
}

/** Add a menu item (with optional portion sizes and modifier groups). */
export function addMenuItem(tx: Tx, input: MenuItemInput): Result<MenuItem, MenuItemError> {
  if (!tx.can('menu')) return err('forbidden');
  const sort = Math.max(0, ...tx.data.items.filter((i) => i.categoryId === input.categoryId).map((i) => i.sortOrder)) + 1;
  const built = normaliseItem(tx, input, tx.id('itm'), sort);
  if (!built.ok) return built;
  tx.put('items', built.value);
  tx.audit(
    'create',
    'menu_item',
    built.value.id,
    summary('Added menu item {name} at {price}', 'إضافة الصنف {name} بسعر {price}', {
      name: { en: built.value.name_en, ar: built.value.name_ar },
      price: moneyText(built.value.price),
    }),
    { price: built.value.price },
  );
  return ok(built.value);
}

/**
 * Change a menu item. Pass `sizes: []` to stop selling it in sizes, and
 * `active: false` to take it off the menu for good (it stays in the sales
 * history). Open orders keep the lines and prices they were keyed at.
 */
export function updateMenuItem(tx: Tx, id: string, patch: Partial<MenuItemInput>): Result<MenuItem, MenuItemError> {
  if (!tx.can('menu')) return err('forbidden');
  const current = tx.data.items.find((i) => i.id === id);
  if (!current) return err('item_not_found');
  const sizes = patch.sizes ?? current.sizes;
  const defaultSizeId = patch.defaultSizeId ?? (patch.sizes ? undefined : current.defaultSizeId);
  const built = normaliseItem(
    tx,
    {
      categoryId: patch.categoryId ?? current.categoryId,
      name_ar: patch.name_ar ?? current.name_ar,
      name_en: patch.name_en ?? current.name_en,
      description_ar: patch.description_ar ?? current.description_ar,
      description_en: patch.description_en ?? current.description_en,
      price: patch.price ?? current.price,
      ...(sizes ? { sizes } : {}),
      ...(defaultSizeId ? { defaultSizeId } : {}),
      modifierGroupIds: patch.modifierGroupIds ?? current.modifierGroupIds,
      station: patch.station ?? (patch.categoryId && patch.categoryId !== current.categoryId ? undefined : current.station),
      prepMinutes: patch.prepMinutes ?? current.prepMinutes,
      available: patch.available ?? current.available,
      active: patch.active ?? current.active ?? true,
      vatable: patch.vatable ?? current.vatable,
      sortOrder: patch.sortOrder ?? current.sortOrder,
    } as MenuItemInput,
    current.id,
    current.sortOrder,
  );
  if (!built.ok) return built;
  tx.put('items', built.value);
  // Recipes of sizes that no longer exist would never be used again.
  const sizeIds = new Set((built.value.sizes ?? []).map((s) => s.id));
  if (tx.data.recipes.some((r) => r.itemId === id && r.sizeId !== null && !sizeIds.has(r.sizeId))) {
    tx.set(
      'recipes',
      tx.data.recipes.filter((r) => r.itemId !== id || r.sizeId === null || sizeIds.has(r.sizeId)),
    );
  }
  tx.audit(
    'update',
    'menu_item',
    built.value.id,
    built.value.active === false && current.active !== false
      ? summary('Took {name} off the menu', 'حذف الصنف {name} من القائمة', { name: { en: built.value.name_en, ar: built.value.name_ar } })
      : summary('Updated menu item {name}', 'تحديث الصنف {name}', { name: { en: built.value.name_en, ar: built.value.name_ar } }),
    { price: built.value.price, previousPrice: current.price, active: built.value.active !== false },
  );
  return ok(built.value);
}

/** Mark an item sold out (86) or available again. */
export function setItemAvailability(tx: Tx, id: string, available: boolean): Result<MenuItem, AvailabilityError> {
  if (!tx.can('availability')) return err('forbidden');
  const current = tx.data.items.find((i) => i.id === id);
  if (!current) return err('item_not_found');
  if (current.available === available) return ok(current);
  const next: MenuItem = { ...current, available };
  tx.put('items', next);
  tx.audit(
    'status',
    'menu_item',
    next.id,
    available
      ? summary('{name} is available again', 'الصنف {name} متوفر مجدداً', { name: { en: next.name_en, ar: next.name_ar } })
      : summary('{name} marked sold out', 'تعليم الصنف {name} كغير متوفر', { name: { en: next.name_en, ar: next.name_ar } }),
    { available },
  );
  return ok(next);
}

/* ----------------------------- modifier groups ---------------------------- */

function normaliseRecipeLines(
  tx: Tx,
  lines: readonly RecipeLine[],
  allowNegative: boolean,
): Result<RecipeLine[], 'ingredient_not_found' | 'invalid_qty'> {
  const merged = new Map<string, number>();
  for (const line of lines) {
    if (!tx.data.ingredients.some((i) => i.id === line.ingredientId)) return err('ingredient_not_found');
    if (typeof line.qty !== 'number' || !Number.isFinite(line.qty) || line.qty === 0 || (!allowNegative && line.qty < 0)) return err('invalid_qty');
    merged.set(line.ingredientId, roundQty((merged.get(line.ingredientId) ?? 0) + line.qty));
  }
  return ok(Array.from(merged, ([ingredientId, qty]) => ({ ingredientId, qty })).filter((l) => l.qty !== 0));
}

function normaliseGroup(tx: Tx, input: ModifierGroupInput, id: string): Result<ModifierGroup, ModifierGroupError> {
  const name = pair(input.name_ar, input.name_en);
  if (!name.en) return err('name_required');
  if (!Array.isArray(input.options) || input.options.length === 0) return err('invalid_options');
  if (!Number.isInteger(input.min) || !Number.isInteger(input.max) || input.min < 0 || input.max < 1 || input.min > input.max) {
    return err('invalid_min_max');
  }
  if (input.min > input.options.length) return err('invalid_min_max');
  const options: ModifierOption[] = [];
  const seen = new Set<string>();
  for (const option of input.options) {
    const optionName = pair(option.name_ar, option.name_en, 60);
    if (!optionName.en) return err('invalid_options');
    if (!isMoney(option.price)) return err('invalid_price');
    const optionId = option.id || tx.id('opt');
    if (seen.has(optionId)) return err('invalid_options');
    seen.add(optionId);
    const built: ModifierOption = { id: optionId, name_ar: optionName.ar, name_en: optionName.en, price: option.price };
    if (option.recipe && option.recipe.length > 0) {
      const recipe = normaliseRecipeLines(tx, option.recipe, true);
      if (!recipe.ok) return recipe;
      if (recipe.value.length > 0) built.recipe = recipe.value;
    }
    options.push(built);
  }
  return ok({ id, name_ar: name.ar, name_en: name.en, min: input.min, max: Math.min(input.max, options.length), options });
}

/** Add a modifier group (milk type, extra shot, spice level, add-ons …). Attach it to items with `updateMenuItem`. */
export function addModifierGroup(tx: Tx, input: ModifierGroupInput): Result<ModifierGroup, ModifierGroupError> {
  if (!tx.can('menu')) return err('forbidden');
  const built = normaliseGroup(tx, input, tx.id('mod'));
  if (!built.ok) return built;
  tx.put('modifierGroups', built.value);
  tx.audit(
    'create',
    'modifier_group',
    built.value.id,
    summary('Added modifier group {name}', 'إضافة مجموعة الإضافات {name}', { name: { en: built.value.name_en, ar: built.value.name_ar } }),
    { options: built.value.options.length },
  );
  return ok(built.value);
}

/** Change a modifier group. Lines already on orders keep the option names and prices they were keyed with. */
export function updateModifierGroup(tx: Tx, id: string, patch: Partial<ModifierGroupInput>): Result<ModifierGroup, ModifierGroupError> {
  if (!tx.can('menu')) return err('forbidden');
  const current = tx.data.modifierGroups.find((g) => g.id === id);
  if (!current) return err('modifier_group_not_found');
  const built = normaliseGroup(
    tx,
    {
      name_ar: patch.name_ar ?? current.name_ar,
      name_en: patch.name_en ?? current.name_en,
      min: patch.min ?? current.min,
      max: patch.max ?? current.max,
      options: patch.options ?? current.options,
    },
    current.id,
  );
  if (!built.ok) return built;
  tx.put('modifierGroups', built.value);
  tx.audit(
    'update',
    'modifier_group',
    built.value.id,
    summary('Updated modifier group {name}', 'تحديث مجموعة الإضافات {name}', { name: { en: built.value.name_en, ar: built.value.name_ar } }),
    { options: built.value.options.length },
  );
  return ok(built.value);
}

/* --------------------------------- recipes -------------------------------- */

/**
 * Set the recipe of a menu item — for one size, or `null` for the general
 * recipe used by every size without its own. An empty list removes the recipe.
 */
export function setRecipe(tx: Tx, itemId: string, sizeId: string | null, lines: readonly RecipeLine[]): Result<Recipe | null, RecipeError> {
  if (!tx.can('recipes')) return err('forbidden');
  const item = tx.data.items.find((i) => i.id === itemId);
  if (!item) return err('item_not_found');
  if (sizeId !== null && !item.sizes?.some((s) => s.id === sizeId)) return err('size_not_found');
  const normalised = normaliseRecipeLines(tx, lines, false);
  if (!normalised.ok) return normalised;
  const others = tx.data.recipes.filter((r) => !(r.itemId === itemId && r.sizeId === sizeId));
  const recipe: Recipe | null = normalised.value.length > 0 ? { itemId, sizeId, lines: normalised.value } : null;
  tx.set('recipes', recipe ? [...others, recipe] : others);
  const sizeName = sizeId ? item.sizes!.find((s) => s.id === sizeId)! : null;
  tx.audit(
    'update',
    'recipe',
    itemId,
    summary('Updated the recipe of {name}{size}', 'تحديث وصفة {name}{size}', {
      name: { en: item.name_en, ar: item.name_ar },
      size: sizeName ? { en: ` (${sizeName.name_en})`, ar: ` (${sizeName.name_ar})` } : '',
    }),
    { lines: normalised.value.length, size: sizeId ?? 'all' },
  );
  return ok(recipe);
}
