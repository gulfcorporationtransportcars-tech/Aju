/**
 * The menu region: bilingual category tabs, a search box and a grid of large item tiles. A tile shows the item in
 * the current language with the other language beneath, its price to three decimals, and a "sold out" state.
 * Cashiers and managers can switch the grid into "sold-out items" mode, where a tap marks an item 86'd or back on.
 */
import { useId, useMemo, useState } from 'react';
import { Ban, CircleCheck, PackageX, SearchX, SlidersHorizontal, UtensilsCrossed } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { Alert, Badge, Button, cn, EmptyState, Money, SearchInput, Tabs, useToast } from '@/core/ui';
import {
  errorMessage,
  fromPrice,
  menuByCategory,
  RESTAURANT_ROLES,
  rc,
  setItemAvailability,
  useRestaurant,
  useRestaurantQuery,
  type MenuItem,
  type ModifierGroup,
  type Order,
} from '@/sectors/restaurant/data';
import { draftUnitsByItem, itemHasOptions, matchesItem } from '../lib';
import { m } from '../messages';
import { TOUCH_ALERT, TOUCH_BADGE, TOUCH_EMPTY } from './bits';

export interface MenuPanelProps {
  /** The order in the cart — its unsent quantities are shown on the tiles. */
  order: Order | null;
  onPick: (item: MenuItem) => void;
  className?: string;
}

export function MenuPanel({ order, onPick, className }: MenuPanelProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const panelId = useId();
  const menu = useRestaurantQuery((data) => menuByCategory(data));
  const groups = useRestaurant((s) => s.modifierGroups);
  const mayMark = useHasRole(RESTAURANT_ROLES.availability);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [marking, setMarking] = useState(false);

  const current = menu.find((entry) => entry.category.id === categoryId) ?? menu[0];
  const searching = query.trim() !== '';
  const items = useMemo(() => {
    if (!searching) return current?.items ?? [];
    return menu.flatMap((entry) => entry.items).filter((item) => matchesItem(item, query));
  }, [menu, current, searching, query]);
  const inOrder = useMemo(() => draftUnitsByItem(order), [order]);

  const toggleAvailability = (item: MenuItem) => {
    const result = setItemAvailability(item.id, !item.available);
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(result.value.available ? m.markedAvailable : m.markedSoldOut, { name: L(item) }));
  };

  if (menu.length === 0) {
    return (
      <section aria-label={tr(m.menuRegion)} className={cn('flex min-h-0 min-w-0 flex-col justify-center', className)}>
        <EmptyState icon={UtensilsCrossed} title={tr(m.menuEmpty)} description={tr(m.menuEmptyHint)} className={TOUCH_EMPTY} />
      </section>
    );
  }

  return (
    <section aria-label={tr(m.menuRegion)} className={cn('flex min-h-0 min-w-0 flex-col', className)}>
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <SearchInput inputSize="touch" value={query} onChange={setQuery} placeholder={tr(m.searchMenu)} className="min-w-0 flex-1" />
        {mayMark ? (
          <Button
            size="touch"
            variant={marking ? 'primary' : 'secondary'}
            icon={marking ? CircleCheck : PackageX}
            aria-pressed={marking}
            onClick={() => setMarking((on) => !on)}
            className="shrink-0 px-4"
            data-testid="pos-availability-toggle"
          >
            <span className={cn(!marking && 'max-sm:sr-only')}>{tr(marking ? m.availabilityDone : m.availability)}</span>
          </Button>
        ) : null}
      </div>

      <Tabs
        variant="pills"
        size="touch"
        label={tr(m.categories)}
        panelId={panelId}
        value={searching ? '' : (current?.category.id ?? '')}
        onChange={(id) => {
          setCategoryId(id);
          setQuery('');
        }}
        tabs={menu.map((entry) => ({ id: entry.category.id, label: L(entry.category), testId: `pos-category-${entry.category.id}` }))}
        className="mx-3 mt-2"
      />

      {marking ? (
        <Alert tone="warn" icon={PackageX} className={cn('mx-3 mt-2', TOUCH_ALERT)}>
          {tr(m.availabilityOn)}
        </Alert>
      ) : null}

      <div id={panelId} role="tabpanel" aria-label={searching ? tr(m.searchResults, { query: query.trim() }) : current ? L(current.category) : undefined} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-3 pb-4">
        {items.length === 0 ? (
          searching ? (
            <EmptyState icon={SearchX} title={tr(m.noItemsFound, { query: query.trim() })} description={tr(m.noItemsFoundHint)} className={TOUCH_EMPTY} />
          ) : (
            <EmptyState icon={UtensilsCrossed} title={tr(m.categoryEmpty)} description={tr(m.menuEmptyHint)} className={TOUCH_EMPTY} />
          )
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2.5 min-[1800px]:grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] min-[1800px]:gap-3">
            {items.map((item) => (
              <li key={item.id} className="min-w-0">
                <ItemTile
                  item={item}
                  groups={groups}
                  inOrder={inOrder.get(item.id) ?? 0}
                  marking={marking}
                  onPick={() => (marking ? toggleAvailability(item) : onPick(item))}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

interface ItemTileProps {
  item: MenuItem;
  groups: readonly ModifierGroup[];
  /** Unsent units of this item on the order in the cart. */
  inOrder: number;
  /** "Sold-out items" mode: a tap toggles availability instead of adding. */
  marking: boolean;
  onPick: () => void;
}

function ItemTile({ item, groups, inOrder, marking, onPick }: ItemTileProps) {
  const { tr, L, lang, money } = useI18n();
  const toast = useToast();
  const soldOut = !item.available;
  const sized = (item.sizes?.length ?? 0) > 1;
  const price = fromPrice(item);
  // The name in the other language runs the other way: aligned to its own end it sits at the tile's start edge,
  // and when it is too long it loses its end, not its beginning.
  const other = lang === 'ar' ? item.name_en : item.name_ar;
  const otherLang = lang === 'ar' ? 'en' : 'ar';
  const blocked = soldOut && !marking;

  return (
    <button
      type="button"
      aria-disabled={blocked || undefined}
      aria-pressed={marking ? soldOut : undefined}
      aria-label={soldOut ? tr(m.itemAriaSoldOut, { name: L(item) }) : tr(m.itemAria, { name: L(item), price: sized ? tr(m.fromPrice, { price: money(price) }) : money(price) })}
      onClick={() => {
        if (blocked) toast.warn(tr(m.itemIsSoldOut, { name: L(item) }), { id: 'pos-sold-out' });
        else onPick();
      }}
      data-testid={`pos-item-${item.id}`}
      data-sold-out={soldOut || undefined}
      className={cn(
        'relative flex h-full min-h-28 w-full flex-col rounded-xl border-2 bg-surface p-3 text-start transition-[background-color,border-color,transform] duration-100',
        blocked ? 'cursor-not-allowed border-line bg-sunken' : 'border-line hover:border-line-strong active:scale-[0.98] active:border-accent active:bg-accent-soft',
        marking && soldOut && 'border-bad/50 bg-bad-soft',
        inOrder > 0 && !marking && 'border-accent',
      )}
    >
      <span className={cn('line-clamp-2 text-base leading-snug font-semibold', blocked ? 'text-ink-2' : 'text-ink')}>{L(item)}</span>
      {other && other !== L(item) ? (
        <span lang={otherLang} dir={otherLang === 'ar' ? 'rtl' : 'ltr'} className="mt-0.5 block w-full truncate text-end text-[15px] text-ink-2">
          {other}
        </span>
      ) : null}
      <span className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-2">
        {soldOut ? (
          <Badge tone="bad" icon={Ban} className={TOUCH_BADGE}>
            {tr(rc.soldOut)}
          </Badge>
        ) : marking ? (
          <Badge tone="good" className={TOUCH_BADGE}>
            {tr(m.available)}
          </Badge>
        ) : (
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-base font-semibold text-accent-ink">
            {sized ? <span className="text-[15px] font-normal text-ink-2">{tr(m.fromLabel)}</span> : null}
            <Money value={price} />
          </span>
        )}
        {!soldOut && !marking && itemHasOptions(item, groups) ? <SlidersHorizontal className="size-[18px] shrink-0 text-ink-3" aria-hidden="true" /> : null}
      </span>
      {inOrder > 0 && !marking ? (
        <span className="num absolute -end-2 -top-2 grid h-7 min-w-7 place-items-center rounded-full bg-accent px-1.5 text-[15px] leading-none font-bold text-accent-fg" title={tr(m.inOrder, { n: inOrder })}>
          {inOrder}
        </span>
      ) : null}
    </button>
  );
}
