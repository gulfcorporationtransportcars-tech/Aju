/**
 * Menu editor: categories (add, rename, reorder, station), the items of each category with their prices, portion
 * sizes, modifier groups, station, prep-time target, VAT flag and the sold-out switch, and the modifier groups
 * with their options and paid add-on prices.
 *
 * The editor reads `data.items` — the POS selector hides items taken off the menu, and they must stay editable.
 * Deep links: `?tab=categories|modifiers`, `?category=<id>` (filters the items), `?item=<id>` (opens the item for editing).
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, BookOpenText, Copy, CookingPot, EyeOff, ListPlus, MoreHorizontal, Pencil, Plus, SlidersHorizontal, Undo2, UtensilsCrossed } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { formatAmount } from '@/core/money';
import { useVat } from '@/core/settings';
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  EmptyState,
  IconButton,
  LinkButton,
  PageHeader,
  Panel,
  Select,
  Switch,
  Tabs,
  cn,
  useToast,
  type Column,
} from '@/core/ui';
import {
  REVENUE_CLASS_LABELS,
  STATION_LABELS,
  errorMessage,
  fromPrice,
  setItemAvailability,
  updateCategory,
  updateMenuItem,
  useRestaurant,
  type MenuCategory,
  type MenuItem,
  type ModifierGroup,
} from '@/sectors/restaurant/data';
import { CategoryFormModal } from './components/CategoryFormModal';
import { ItemFormDrawer, type ItemFormMode } from './components/ItemFormDrawer';
import { GroupRule, PriceCell, StationBadge } from './components/menuBits';
import { ModifierGroupFormModal } from './components/ModifierGroupFormModal';
import { countText } from './components/shared';
import { moved } from './lib';
import { COUNTS, m, menu } from './messages';

type MenuTab = 'items' | 'categories' | 'modifiers';

export default function MenuPage() {
  const { tr, L, lang, pct, amount } = useI18n();
  useDocumentTitle(tr(menu.title));
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const vat = useVat();
  const vatMode = { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, menuPricesIncludeVat: vat.menuPricesIncludeVat };
  const categories = useRestaurant((state) => state.categories);
  const items = useRestaurant((state) => state.items);
  const groups = useRestaurant((state) => state.modifierGroups);
  const [params, patch] = useQueryParams();

  const tabParam = params.get('tab');
  const tab: MenuTab = tabParam === 'modifiers' || tabParam === 'categories' ? tabParam : 'items';
  const sortedCategories = useMemo(() => [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)), [categories]);
  const categoryId = sortedCategories.some((category) => category.id === params.get('category')) ? params.get('category') : null;

  const [showRetired, setShowRetired] = useState(false);
  const [soldOutOnly, setSoldOutOnly] = useState(false);
  const [categoryForm, setCategoryForm] = useState<{ category: MenuCategory | null } | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormMode | null>(null);
  const [groupForm, setGroupForm] = useState<{ group: ModifierGroup | null } | null>(null);
  const [retiring, setRetiring] = useState<MenuItem | null>(null);

  // `?item=<id>` opens that item for editing; closing the drawer clears it.
  const linkedItem = items.find((item) => item.id === params.get('item')) ?? null;
  const formMode: ItemFormMode | null = itemForm ?? (linkedItem ? { kind: 'edit', item: linkedItem } : null);
  const closeItemForm = () => {
    setItemForm(null);
    if (params.get('item')) patch({ item: '' });
  };

  const onMenu = (item: MenuItem) => item.active !== false;
  const countOf = (id: string) => items.filter((item) => item.categoryId === id && onMenu(item)).length;
  const order = useMemo(() => new Map(sortedCategories.map((category, index) => [category.id, index])), [sortedCategories]);
  const rows = useMemo(
    () =>
      items
        .filter((item) => (!categoryId || item.categoryId === categoryId) && (showRetired || onMenu(item)) && (!soldOutOnly || (!item.available && onMenu(item))))
        .sort((a, b) => (order.get(a.categoryId) ?? 0) - (order.get(b.categoryId) ?? 0) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)),
    [items, categoryId, showRetired, soldOutOnly, order],
  );
  const retiredCount = items.filter((item) => !onMenu(item)).length;
  const usedBy = (groupId: string) => items.filter((item) => onMenu(item) && item.modifierGroupIds.includes(groupId));

  /* -------------------------------- actions -------------------------------- */

  const moveCategory = (index: number, direction: -1 | 1) => {
    const category = sortedCategories[index];
    if (!category) return;
    const next = moved(sortedCategories, index, direction);
    for (const [position, entry] of next.entries()) {
      if (entry.sortOrder === position + 1) continue;
      const result = updateCategory(entry.id, { sortOrder: position + 1 });
      if (!result.ok) return void toast.error(tr(errorMessage(result.error)));
    }
    toast.success(tr(menu.categoryMoved, { name: L(category) }), { id: 'category-moved' });
  };

  const toggleAvailability = (item: MenuItem, available: boolean) => {
    const result = setItemAvailability(item.id, available);
    if (!result.ok) return void toast.error(tr(errorMessage(result.error)));
    if (available) toast.success(tr(menu.markedAvailable, { name: L(item) }));
    else toast.warn(tr(menu.markedSoldOut, { name: L(item) }), { description: tr(menu.markedSoldOutBody) });
  };

  const setOnMenu = (item: MenuItem, active: boolean) => {
    const result = updateMenuItem(item.id, { active });
    if (!result.ok) return void toast.error(tr(errorMessage(result.error)));
    toast.success(tr(active ? menu.restored : menu.retired1, { name: L(item) }));
  };

  /* --------------------------------- columns ------------------------------- */

  const otherName = (record: { name_ar: string; name_en: string }) => (lang === 'ar' ? record.name_en : record.name_ar);
  const categoryName = (id: string) => {
    const category = categories.find((candidate) => candidate.id === id);
    return category ? L(category) : '—';
  };

  const itemColumns: Column<MenuItem>[] = [
    {
      key: 'name',
      header: tr(menu.colItem),
      cell: (item) => (
        <div className="flex min-w-32 flex-col @min-[40rem]:min-w-40">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{L(item)}</span>
            {!onMenu(item) ? (
              <Badge size="sm" icon={EyeOff}>
                {tr(menu.retired)}
              </Badge>
            ) : null}
          </span>
          <span className="self-start text-[13px] text-ink-2" lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'}>
            {otherName(item)}
          </span>
          {/* In a narrow table (a phone) the price column folds in here, so availability and actions stay in view. */}
          <span className="mt-0.5 text-[13px] @min-[40rem]:hidden">
            <PriceCell price={fromPrice(item)} vatable={item.vatable} vat={vatMode} prefix={item.sizes && item.sizes.length > 1 ? tr(menu.fromPrice) : undefined} />
          </span>
        </div>
      ),
      sortValue: (item) => L(item),
    },
    ...(categoryId
      ? []
      : [
          {
            key: 'category',
            header: tr(menu.colCategory),
            cell: (item: MenuItem) => <span className="text-ink-2">{categoryName(item.categoryId)}</span>,
            sortValue: (item: MenuItem) => order.get(item.categoryId) ?? 0,
            hideBelow: 'md' as const,
          },
        ]),
    {
      key: 'price',
      header: tr(menu.colPrice),
      align: 'end',
      cell: (item) => <PriceCell price={fromPrice(item)} vatable={item.vatable} vat={vatMode} prefix={item.sizes && item.sizes.length > 1 ? tr(menu.fromPrice) : undefined} />,
      sortValue: (item) => fromPrice(item),
      hideBelowWidth: 640,
    },
    {
      key: 'sizes',
      header: tr(menu.colSizes),
      cell: (item) =>
        item.sizes?.length ? (
          <ul className="flex flex-col text-[13px]">
            {item.sizes.map((size) => (
              <li key={size.id} className="flex items-baseline justify-between gap-3">
                <span className="text-ink-2">{L(size)}</span>
                <span className="num">{amount(size.price)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-[13px] text-ink-3">{tr(menu.oneSize)}</span>
        ),
      sortValue: (item) => item.sizes?.length ?? 0,
      hideBelowWidth: 1024,
    },
    {
      key: 'modifiers',
      header: tr(menu.colModifiers),
      cell: (item) => {
        const attached = item.modifierGroupIds.map((id) => groups.find((group) => group.id === id)).filter((group): group is ModifierGroup => !!group);
        return attached.length ? (
          <span className="text-[13px] text-ink-2" title={attached.map((group) => L(group)).join(lang === 'ar' ? '، ' : ', ')}>
            {countText(attached.length, COUNTS.groups, lang)}
          </span>
        ) : (
          <span className="text-ink-3">—</span>
        );
      },
      sortValue: (item) => item.modifierGroupIds.length,
      hideBelowWidth: 1024,
    },
    {
      key: 'kitchen',
      header: tr(menu.colStation),
      cell: (item) => (
        <span className="flex flex-col text-[13px]">
          <span>{tr(STATION_LABELS[item.station])}</span>
          <span className="text-ink-2">{tr(menu.prepTarget, { time: countText(item.prepMinutes, COUNTS.minutes, lang) })}</span>
        </span>
      ),
      sortValue: (item) => `${item.station}-${String(item.prepMinutes).padStart(3, '0')}`,
      hideBelow: 'lg',
    },
    {
      key: 'available',
      header: tr(menu.colAvailability),
      cell: (item) =>
        onMenu(item) ? (
          <Switch
            checked={item.available}
            onChange={(available) => toggleAvailability(item, available)}
            label={
              <>
                <span aria-hidden="true" className={cn('whitespace-nowrap', !item.available && 'font-medium text-warn')}>
                  {tr(item.available ? menu.available : menu.soldOut)}
                </span>
                <span className="sr-only">{tr(menu.availabilityOf, { name: L(item) })}</span>
              </>
            }
          />
        ) : (
          <span className="text-[13px] text-ink-3">{tr(menu.retired)}</span>
        ),
      sortValue: (item) => (onMenu(item) ? (item.available ? 0 : 1) : 2),
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      cell: (item) => (
        <DropdownMenu
          label={tr(menu.itemActions, { name: L(item) })}
          trigger={<IconButton icon={MoreHorizontal} label={tr(menu.itemActions, { name: L(item) })} data-testid={`item-actions-${item.id}`} />}
          items={[
            { id: 'edit', label: tr(menu.edit), icon: Pencil, onSelect: () => setItemForm({ kind: 'edit', item }), testId: 'item-edit' },
            { id: 'duplicate', label: tr(menu.duplicate), icon: Copy, onSelect: () => setItemForm({ kind: 'duplicate', item }), testId: 'item-duplicate' },
            { id: 'recipe', label: tr(menu.openRecipe), icon: CookingPot, onSelect: () => navigate(path(`recipes?item=${item.id}`)), testId: 'item-recipe' },
            { separator: true },
            onMenu(item)
              ? { id: 'retire', label: tr(menu.retire), icon: EyeOff, tone: 'danger', onSelect: () => setRetiring(item), testId: 'item-retire' }
              : { id: 'restore', label: tr(menu.restore), icon: Undo2, onSelect: () => setOnMenu(item, true), testId: 'item-restore' },
          ]}
        />
      ),
    },
  ];

  const groupColumns: Column<ModifierGroup>[] = [
    {
      key: 'name',
      header: tr(menu.colGroup),
      cell: (group) => (
        <div className="flex min-w-32 flex-col">
          <span className="font-medium">{L(group)}</span>
          <span className="self-start text-[13px] text-ink-2" lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'}>
            {otherName(group)}
          </span>
        </div>
      ),
      sortValue: (group) => L(group),
    },
    { key: 'rule', header: tr(menu.colRule), cell: (group) => <GroupRule group={group} />, sortValue: (group) => group.min * 100 + group.max },
    {
      key: 'options',
      header: tr(menu.colOptions),
      cell: (group) => (
        <ul className="flex max-w-xl flex-wrap gap-1.5">
          {group.options.map((option) => (
            <li key={option.id} className="inline-flex items-baseline gap-1.5 rounded-md border border-line px-2 py-0.5 text-[13px]">
              <span>{L(option)}</span>
              {option.price > 0 ? <span className="num font-medium text-accent-ink">{`+${amount(option.price)}`}</span> : null}
            </li>
          ))}
        </ul>
      ),
      sortValue: (group) => group.options.length,
    },
    {
      key: 'usedBy',
      header: tr(menu.colUsedBy),
      align: 'end',
      cell: (group) => {
        const using = usedBy(group.id);
        return using.length ? (
          <span className="whitespace-nowrap" title={using.slice(0, 12).map((item) => L(item)).join(lang === 'ar' ? '، ' : ', ')}>
            {countText(using.length, COUNTS.items, lang)}
          </span>
        ) : (
          <span className="text-ink-3">{tr(menu.notUsed)}</span>
        );
      },
      sortValue: (group) => usedBy(group.id).length,
      hideBelow: 'md',
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      cell: (group) => <IconButton icon={Pencil} label={tr(menu.editCategory, { name: L(group) })} onClick={() => setGroupForm({ group })} />,
    },
  ];

  const categoryColumns: Column<MenuCategory>[] = [
    {
      key: 'order',
      header: tr(menu.colOrder),
      cell: (_category, index) => <span className="num text-ink-2">{index + 1}</span>,
      className: 'w-12',
    },
    {
      key: 'name',
      header: tr(menu.colCategory),
      cell: (category) => (
        <div className="flex min-w-32 flex-col">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{L(category)}</span>
            {!category.active ? (
              <Badge size="sm" icon={EyeOff}>
                {tr(menu.hidden)}
              </Badge>
            ) : null}
          </span>
          <span className="self-start text-[13px] text-ink-2" lang={lang === 'ar' ? 'en' : 'ar'} dir={lang === 'ar' ? 'ltr' : 'rtl'}>
            {otherName(category)}
          </span>
        </div>
      ),
    },
    { key: 'station', header: tr(menu.categoryStation), cell: (category) => <StationBadge station={category.station} /> },
    { key: 'revenue', header: tr(menu.revenueClass), cell: (category) => <span className="text-ink-2">{tr(REVENUE_CLASS_LABELS[category.revenueClass])}</span>, hideBelow: 'md' },
    {
      key: 'items',
      header: tr(menu.tabItems),
      align: 'end',
      cell: (category) => (
        <button type="button" className="num rounded-sm font-medium text-accent-ink underline-offset-2 hover:underline" onClick={() => patch({ tab: '', category: category.id })}>
          {countOf(category.id)}
        </button>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      cell: (category, index) => (
        <span className="inline-flex items-center">
          <IconButton icon={ArrowUp} label={tr(m.moveUp, { name: L(category) })} disabled={index === 0} onClick={() => moveCategory(index, -1)} />
          <IconButton icon={ArrowDown} label={tr(m.moveDown, { name: L(category) })} disabled={index === sortedCategories.length - 1} onClick={() => moveCategory(index, 1)} />
          <IconButton icon={Pencil} label={tr(menu.editCategory, { name: L(category) })} onClick={() => setCategoryForm({ category })} />
        </span>
      ),
    },
  ];

  const rate = ltr(pct(vat.ratePct, Number.isInteger(vat.ratePct) ? 0 : 1));
  const vatNote = !vat.vatEnabled || vat.ratePct <= 0 ? tr(menu.vatOff) : tr(vat.menuPricesIncludeVat ? menu.vatIncluded : menu.vatExcluded, { rate });
  const filtersOn = soldOutOnly || showRetired || categoryId !== null;
  const clearFilters = () => {
    setSoldOutOnly(false);
    setShowRetired(false);
    patch({ category: '' });
  };

  return (
    <>
      <PageHeader
        title={tr(menu.title)}
        subtitle={tr(menu.subtitle)}
        actions={
          tab === 'items' ? (
            <Button variant="primary" icon={Plus} onClick={() => setItemForm({ kind: 'add', categoryId })} disabled={categories.length === 0} data-testid="menu-add-item">
              {tr(menu.addItem)}
            </Button>
          ) : tab === 'categories' ? (
            <Button variant="primary" icon={ListPlus} onClick={() => setCategoryForm({ category: null })} data-testid="menu-add-category">
              {tr(menu.addCategory)}
            </Button>
          ) : (
            <Button variant="primary" icon={Plus} onClick={() => setGroupForm({ group: null })} data-testid="menu-add-group">
              {tr(menu.addGroup)}
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-4">
        <Tabs<MenuTab>
          label={tr(menu.tabs)}
          value={tab}
          onChange={(next) => patch({ tab: next === 'items' ? '' : next })}
          panelId="menu-panel"
          tabs={[
            { id: 'items', label: tr(menu.tabItems), icon: UtensilsCrossed, badge: items.filter(onMenu).length, testId: 'menu-tab-items' },
            { id: 'categories', label: tr(menu.categories), icon: BookOpenText, badge: categories.length, testId: 'menu-tab-categories' },
            { id: 'modifiers', label: tr(menu.tabModifiers), icon: SlidersHorizontal, badge: groups.length, testId: 'menu-tab-modifiers' },
          ]}
        />

        <div id="menu-panel" role="tabpanel" className="flex flex-col gap-3">
          {tab === 'items' ? (
            <>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2" data-testid="menu-vat-note">
                <span>{vatNote}</span>
                <LinkButton to={path('branches#tax')} size="sm" variant="ghost">
                  {tr(menu.vatChange)}
                </LinkButton>
              </p>
              <Panel padding="none">
                <DataTable
                  bare
                  caption={tr(menu.itemsCaption)}
                  columns={itemColumns}
                  rows={rows}
                  rowKey={(item) => item.id}
                  onRowClick={(item) => setItemForm({ kind: 'edit', item })}
                  search={{ placeholder: tr(menu.searchItems), text: (item) => `${item.name_ar} ${item.name_en} ${item.description_ar} ${item.description_en}` }}
                  toolbar={
                    <>
                      <Select
                        aria-label={tr(menu.colCategory)}
                        className="w-full sm:w-56"
                        value={categoryId ?? 'all'}
                        onChange={(value) => patch({ category: value === 'all' ? '' : value })}
                        options={[
                          { value: 'all', label: `${tr(menu.allCategories)} (${items.filter(onMenu).length})` },
                          ...sortedCategories.map((category) => ({ value: category.id, label: `${L(category)} (${countOf(category.id)})` })),
                        ]}
                      />
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1">
                        <Checkbox checked={soldOutOnly} onChange={setSoldOutOnly} label={tr(menu.soldOutOnly)} />
                        {retiredCount > 0 || showRetired ? <Checkbox checked={showRetired} onChange={setShowRetired} label={tr(menu.showRetired)} /> : null}
                      </div>
                    </>
                  }
                  rowClassName={(item) => (onMenu(item) ? undefined : 'opacity-70')}
                  pageSize={20}
                  csv={{
                    filename: tr(menu.csvName),
                    headers: [tr(common.nameAr), tr(common.nameEn), tr(menu.colCategory), tr(menu.colPrice), tr(menu.colSizes), tr(menu.colStation), tr(menu.colPrep), tr(common.vat), tr(menu.colAvailability)],
                    row: (item) => [
                      item.name_ar,
                      item.name_en,
                      categoryName(item.categoryId),
                      formatAmount(fromPrice(item), { grouping: false }),
                      (item.sizes ?? []).map((size) => `${L(size)} ${formatAmount(size.price, { grouping: false })}`).join(' / '),
                      tr(STATION_LABELS[item.station]),
                      item.prepMinutes,
                      tr(item.vatable ? common.yes : common.no),
                      tr(!onMenu(item) ? menu.retired : item.available ? menu.available : menu.soldOut),
                    ],
                  }}
                  empty={
                    soldOutOnly || showRetired ? (
                      <EmptyState title={tr(m.noMatchTitle)} description={tr(m.noMatchBody)} action={filtersOn ? <Button onClick={clearFilters}>{tr(m.clearFilters)}</Button> : undefined} />
                    ) : (
                      <EmptyState
                        icon={UtensilsCrossed}
                        title={tr(categories.length === 0 ? menu.noCategories : menu.noItems)}
                        description={tr(categories.length === 0 ? menu.noCategoriesBody : menu.noItemsBody)}
                        action={
                          categories.length === 0 ? (
                            <Button variant="primary" icon={ListPlus} onClick={() => setCategoryForm({ category: null })}>
                              {tr(menu.addCategory)}
                            </Button>
                          ) : (
                            <Button variant="primary" icon={Plus} onClick={() => setItemForm({ kind: 'add', categoryId })}>
                              {tr(menu.addItem)}
                            </Button>
                          )
                        }
                      />
                    )
                  }
                />
              </Panel>
            </>
          ) : tab === 'categories' ? (
            <>
              <p className="text-[13px] text-ink-2">{tr(menu.categoriesHint)}</p>
              <Panel padding="none">
                <DataTable
                  bare
                  caption={tr(menu.categories)}
                  columns={categoryColumns}
                  rows={sortedCategories}
                  rowKey={(category) => category.id}
                  onRowClick={(category) => setCategoryForm({ category })}
                  pageSize={0}
                  empty={
                    <EmptyState
                      icon={BookOpenText}
                      title={tr(menu.noCategories)}
                      description={tr(menu.noCategoriesBody)}
                      action={
                        <Button variant="primary" icon={ListPlus} onClick={() => setCategoryForm({ category: null })}>
                          {tr(menu.addCategory)}
                        </Button>
                      }
                    />
                  }
                />
              </Panel>
            </>
          ) : (
            <Panel padding="none">
              <DataTable
                bare
                caption={tr(menu.groupsCaption)}
                columns={groupColumns}
                rows={groups}
                rowKey={(group) => group.id}
                onRowClick={(group) => setGroupForm({ group })}
                search={{
                  placeholder: tr(menu.searchGroups),
                  text: (group) => `${group.name_ar} ${group.name_en} ${group.options.map((option) => `${option.name_ar} ${option.name_en}`).join(' ')}`,
                }}
                pageSize={0}
                empty={
                  <EmptyState
                    icon={SlidersHorizontal}
                    title={tr(menu.noGroups)}
                    description={tr(menu.noGroupsBody)}
                    action={
                      <Button variant="primary" icon={Plus} onClick={() => setGroupForm({ group: null })}>
                        {tr(menu.addGroup)}
                      </Button>
                    }
                  />
                }
              />
            </Panel>
          )}
        </div>
      </div>

      {categoryForm ? <CategoryFormModal key={categoryForm.category?.id ?? 'new'} category={categoryForm.category} open onClose={() => setCategoryForm(null)} /> : null}
      {formMode ? <ItemFormDrawer key={`${formMode.kind}-${formMode.kind === 'add' ? 'new' : formMode.item.id}`} mode={formMode} open onClose={closeItemForm} /> : null}
      {groupForm ? <ModifierGroupFormModal key={groupForm.group?.id ?? 'new'} group={groupForm.group} open onClose={() => setGroupForm(null)} /> : null}
      <ConfirmDialog
        open={retiring !== null}
        tone="danger"
        title={retiring ? tr(menu.retireTitle, { name: L(retiring) }) : ''}
        message={tr(menu.retireBody)}
        confirmLabel={tr(menu.retire)}
        onCancel={() => setRetiring(null)}
        onConfirm={() => {
          if (retiring) setOnMenu(retiring, false);
          setRetiring(null);
        }}
      />
    </>
  );
}
