/**
 * Sold-out items from the kitchen display: the cook or the barista switches a dish or a drink off the moment the
 * kitchen runs out of it (86), and back on when it is in again. The till stops selling it at once (the store
 * syncs every window of the device). Shown to the roles that may do it (`RESTAURANT_ROLES.availability`).
 */
import { useMemo, useState } from 'react';
import { Ban } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { Badge, Button, cn, Drawer, EmptyState, normalizeSearchText, SearchInput, Switch, useToast } from '@/core/ui';
import { RESTAURANT_ROLES, errorMessage, menuByCategory, setItemAvailability, useRestaurantQuery, type MenuItem } from '@/sectors/restaurant/data';
import type { StationView } from '../board';
import { m } from '../messages';

export function SoldOutControl({ view, className }: { view: StationView; className?: string }) {
  const { tr } = useI18n();
  const mayMark = useHasRole(RESTAURANT_ROLES.availability);
  const [open, setOpen] = useState(false);
  const soldOut = useRestaurantQuery((data) => data.items.filter((item) => item.active !== false && !item.available && (view === 'all' || item.station === view)).length, [view]);
  if (!mayMark) return null;
  return (
    <>
      <Button
        size="lg"
        icon={Ban}
        onClick={() => setOpen(true)}
        data-testid="kds-sold-out"
        aria-label={soldOut > 0 ? `${tr(m.soldOutTitle)}: ${tr(m.soldOutCount, { n: soldOut })}` : tr(m.soldOutTitle)}
        className={cn('h-12 px-4 text-base', className)}
      >
        <span>{tr(m.soldOutButton)}</span>
        {soldOut > 0 ? <span className="num inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-bad px-2 text-[15px] font-semibold text-surface">{soldOut}</span> : null}
      </Button>
      {open ? <SoldOutDrawer view={view} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SoldOutDrawer({ view, onClose }: { view: StationView; onClose: () => void }) {
  const { tr, L, lang } = useI18n();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const menu = useRestaurantQuery((data) => menuByCategory(data), []);

  const groups = useMemo(() => {
    const needle = normalizeSearchText(query);
    return menu
      .map(({ category, items }) => ({
        category,
        items: items.filter(
          (item) => (view === 'all' || item.station === view) && (!needle || normalizeSearchText(`${item.name_en} ${item.name_ar}`).includes(needle)),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [menu, view, query]);

  const toggle = (item: MenuItem, available: boolean) => {
    const result = setItemAvailability(item.id, available);
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(available ? m.markedAvailable : m.markedSoldOut, { name: L(item, 'name') }));
  };

  const other = (item: MenuItem) => (lang === 'ar' ? item.name_en : item.name_ar);

  return (
    <Drawer open onClose={onClose} title={tr(m.soldOutTitle)} description={tr(m.soldOutHint)} width="md">
      <div className="flex flex-col gap-4" data-testid="kds-sold-out-drawer">
        <SearchInput value={query} onChange={setQuery} placeholder={tr(m.soldOutSearch)} aria-label={tr(m.soldOutSearch)} inputSize="touch" />
        {groups.length === 0 ? <EmptyState title={tr(m.soldOutNone)} /> : null}
        {groups.map(({ category, items }) => (
          <section key={category.id} aria-label={L(category, 'name')}>
            <h3 className="mb-1 text-base font-semibold text-ink">{L(category, 'name')}</h3>
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              {items.map((item) => (
                <li key={item.id} className="flex min-h-14 items-center gap-3 px-3">
                  <Switch
                    checked={item.available}
                    onChange={(available) => toggle(item, available)}
                    className="min-h-14 flex-1 py-2"
                    label={
                      <span className="flex min-w-0 flex-col">
                        <span className="text-base font-medium text-ink">{L(item, 'name')}</span>
                        {other(item) && other(item) !== L(item, 'name') ? (
                          <span className="text-[15px] text-ink-2" lang={lang === 'ar' ? 'en' : 'ar'}>
                            {other(item)}
                          </span>
                        ) : null}
                      </span>
                    }
                  />
                  {item.available ? null : (
                    <Badge tone="bad" icon={Ban} className="shrink-0">
                      {tr(m.soldOutButton)}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Drawer>
  );
}
