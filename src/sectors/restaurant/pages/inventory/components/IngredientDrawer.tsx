/**
 * Ingredient detail, in a drawer: the facts, the lots on the shelf in first-expiry-first-out order, a week of
 * theoretical usage from sales, the recent stock movements and the recipes that use the ingredient.
 */
import { useMemo } from 'react';
import {
  ArrowDownToLine,
  ClipboardList,
  CookingPot,
  FileInput,
  Pencil,
  ReceiptText,
  SearchX,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useAuditEntries } from '@/core/audit';
import { BarChart, ChartCard } from '@/core/charts';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { Alert, Badge, Button, cn, Drawer, EmptyState, ExpiryBadge, KeyValue, LinkButton, Money, type Tone } from '@/core/ui';
import { Link } from 'react-router-dom';
import {
  INGREDIENT_CATEGORY_LABELS,
  WASTAGE_REASON_LABELS,
  ingredientCost,
  useRestaurant,
  type InventoryRow,
  type StockBatch,
} from '@/sectors/restaurant/data';
import {
  EXPIRY_ALERT_DAYS,
  bigUnitOf,
  dailyUsage,
  dayLabel,
  ingredientMovements,
  lastPurchase,
  recipesUsing,
  toDisplay,
  type MovementKind,
  type StockMovement,
} from '../lib';
import { COUNTS, m, MOVEMENT_LABELS, UNIT_LABELS } from '../messages';
import { CountNeededBadge, countText, Qty, qtyString, Section, staffName, StockBadge, UnitCost } from './common';

const MOVEMENT_LOOK: Record<MovementKind, { tone: Tone; icon: LucideIcon }> = {
  sale: { tone: 'neutral', icon: ReceiptText },
  restock: { tone: 'good', icon: ArrowDownToLine },
  wastage: { tone: 'bad', icon: Trash2 },
  count: { tone: 'info', icon: ClipboardList },
  return: { tone: 'good', icon: Undo2 },
};

const MOVEMENT_LIMIT = 30;

/** First expiry first out: dated lots by expiry, then undated lots by delivery date. */
function fefo(a: StockBatch, b: StockBatch): number {
  if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate) || a.receivedAt.localeCompare(b.receivedAt);
  if (a.expiryDate) return -1;
  if (b.expiryDate) return 1;
  return a.receivedAt.localeCompare(b.receivedAt);
}

export interface IngredientDrawerProps {
  /** Ingredient id from the address (`?ingredient=`), or `null` when the drawer is closed. */
  ingredientId: string | null;
  rows: readonly InventoryRow[];
  canManage: boolean;
  canWaste: boolean;
  /** Whether the signed-in role can open the recipes and restock screens. */
  canOpenKitchenLead: boolean;
  path: (relative: string) => string;
  onClose: () => void;
  onEdit: (row: InventoryRow) => void;
  onCount: (row: InventoryRow) => void;
}

export function IngredientDrawer({ ingredientId, rows, canManage, canWaste, canOpenKitchenLead, path, onClose, onEdit, onCount }: IngredientDrawerProps) {
  const { tr, L } = useI18n();
  const row = ingredientId ? rows.find((r) => r.id === ingredientId) : undefined;
  return (
    <Drawer
      open={ingredientId !== null}
      onClose={onClose}
      width="xl"
      title={row ? L(row) : tr(m.detailNotFoundTitle)}
      description={row ? tr(INGREDIENT_CATEGORY_LABELS[row.category]) : undefined}
      footer={
        row && (canManage || canWaste) ? (
          <>
            {canWaste ? (
              <LinkButton to={`${path('wastage')}?log=${encodeURIComponent(row.id)}`} icon={Trash2} className="me-auto">
                {tr(m.logWastageOf)}
              </LinkButton>
            ) : null}
            {canManage ? (
              <>
                <Button icon={Pencil} onClick={() => onEdit(row)} data-testid="ingredient-edit">
                  {tr(m.editIngredient)}
                </Button>
                <Button variant="primary" icon={ClipboardList} onClick={() => onCount(row)} data-testid="ingredient-count">
                  {tr(m.stockCount)}
                </Button>
              </>
            ) : null}
          </>
        ) : undefined
      }
    >
      {row ? (
        <IngredientDetail row={row} path={path} canOpenKitchenLead={canOpenKitchenLead} />
      ) : (
        <EmptyState icon={SearchX} title={tr(m.detailNotFoundTitle)} description={tr(m.detailNotFoundBody)} />
      )}
    </Drawer>
  );
}

function IngredientDetail({ row, path, canOpenKitchenLead }: { row: InventoryRow; path: (relative: string) => string; canOpenKitchenLead: boolean }) {
  const { tr, L, lang, date, time, num } = useI18n();
  const data = useRestaurant();
  const auditEntries = useAuditEntries();
  const today = todayISO();

  const lots = useMemo(() => [...row.batches].sort(fefo), [row.batches]);
  const firstUsable = lots.find((lot) => !lot.expiryDate || lot.expiryDate >= today);
  const usage = useMemo(() => dailyUsage(data, row.id, 7, today), [data, row.id, today]);
  const movements = useMemo(() => ingredientMovements(data, row.id, auditEntries), [data, row.id, auditEntries]);
  const uses = useMemo(() => recipesUsing(data, row.id), [data, row.id]);
  const purchase = useMemo(() => lastPurchase(data.restocks, row.id, data.activeBranchId), [data.restocks, data.activeBranchId, row.id]);

  const weekUsage = usage.reduce((sum, day) => sum + day.qty, 0);
  const perDay = weekUsage / usage.length;
  const usable = Math.max(0, row.stockQty - row.expiredQty);
  const daysCover = perDay > 0 ? Math.floor(usable / perDay) : null;

  // The chart reads in kilograms / litres once a day's usage reaches four digits.
  const chartUnit = usage.some((day) => day.qty >= 1000) ? bigUnitOf(row.unit) : row.unit;
  const chartData = usage.map((day) => ({ key: day.date, label: dayLabel(day.date), values: { used: toDisplay(day.qty, chartUnit) } }));
  const chartSeries = [{ id: 'used', label: `${tr(m.usageSeries)} (${tr(UNIT_LABELS[chartUnit])})` }];
  const chartFormat = (value: number) => `${num(value, value >= 100 || Number.isInteger(value) ? 0 : value >= 10 ? 1 : 2)} ${tr(UNIT_LABELS[chartUnit])}`;

  const source = (lot: StockBatch) =>
    lot.invoiceNo ? (
      canOpenKitchenLead ? (
        <Link to={`${path('restock')}?invoice=${encodeURIComponent(lot.invoiceNo)}`} className="num text-accent-ink underline-offset-2 hover:underline">
          {lot.invoiceNo}
        </Link>
      ) : (
        <span className="num">{lot.invoiceNo}</span>
      )
    ) : (
      <span className="text-ink-2">{tr(m.sourceNone)}</span>
    );

  const movementDetail = (movement: StockMovement) => {
    if (movement.kind === 'sale') return countText(movement.receipts ?? 0, COUNTS.receipts, lang);
    if (movement.kind === 'restock') {
      return (
        <>
          {canOpenKitchenLead && movement.ref ? (
            <Link to={`${path('restock')}?invoice=${encodeURIComponent(movement.ref)}`} className="num text-accent-ink underline-offset-2 hover:underline">
              {movement.ref}
            </Link>
          ) : (
            <span className="num">{movement.ref}</span>
          )}{' '}
          <span dir="auto">{lang === 'ar' ? movement.supplier_ar : movement.supplier_en}</span>
        </>
      );
    }
    if (movement.kind === 'wastage') {
      return (
        <>
          <span className="num">{movement.ref}</span> {movement.reason ? tr(WASTAGE_REASON_LABELS[movement.reason]) : ''}
          {movement.dish_en ? ` ${tr(m.movementInDish, { dish: lang === 'ar' ? (movement.dish_ar ?? '') : movement.dish_en })}` : ''}
        </>
      );
    }
    if (movement.kind === 'count') {
      return (
        <>
          {tr(m.movementCount, { before: qtyString(movement.before ?? 0, row.unit, lang), after: qtyString(movement.after ?? 0, row.unit, lang) })}
          {movement.note ? (
            <span className="block text-ink-3" dir="auto">
              {movement.note}
            </span>
          ) : null}
        </>
      );
    }
    return <span className="num">{movement.ref}</span>;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <StockBadge status={row.status} />
        {row.shortQty > 0 ? <CountNeededBadge /> : null}
        {row.expiredQty > 0 ? <Badge tone="bad">{tr(m.expiredLot)}</Badge> : null}
        {row.perishable ? <Badge icon={false}>{tr(m.factPerishable)}</Badge> : null}
        {!row.active ? <Badge>{tr(m.retired)}</Badge> : null}
      </div>

      {row.shortQty > 0 ? (
        <Alert tone="info" icon={ClipboardList} title={tr(m.shortAlertTitle, { qty: qtyString(row.shortQty, row.unit, lang) })}>
          {tr(m.shortAlertBody)}
        </Alert>
      ) : null}

      <KeyValue
        columns={3}
        items={[
          { label: tr(m.onHand), value: <Qty value={row.stockQty} unit={row.unit} strong /> },
          { label: tr(m.minimum), value: <Qty value={row.minQty} unit={row.unit} /> },
          { label: tr(m.stockValue), value: <Money value={row.value} /> },
          { label: tr(m.averageCost), value: <UnitCost costMilli={row.costMilli} unit={row.unit} /> },
          {
            label: tr(m.factPack),
            value: (
              <span>
                {L(row, 'pack') || <Qty value={row.packQty} unit={row.unit} />}
              </span>
            ),
          },
          {
            label: tr(m.factShelfLife),
            value: row.shelfLifeDays ? countText(row.shelfLifeDays, COUNTS.days, lang) : <span className="font-normal text-ink-2">{tr(m.noExpiry)}</span>,
          },
          {
            label: tr(m.factDaysCover),
            value:
              daysCover === null ? (
                <span className="font-normal text-ink-2">{tr(m.daysCoverNone)}</span>
              ) : (
                <span className="font-normal">{tr(m.daysCoverValue, { days: countText(daysCover, COUNTS.days, lang) })}</span>
              ),
          },
          {
            label: tr(m.lastBought),
            value: purchase ? (
              <span className="font-normal">
                <span dir="auto">{lang === 'ar' ? purchase.invoice.supplierName_ar : purchase.invoice.supplierName_en}</span>
                <span className="tabular block text-[13px] text-ink-2">{date(purchase.invoice.date)}</span>
              </span>
            ) : (
              <span className="font-normal text-ink-2">{tr(m.neverBought)}</span>
            ),
          },
        ]}
      />

      <Section title={tr(m.lotsHeading)} subtitle={tr(m.lotsSubtitle)}>
        {lots.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-4 py-4 text-center text-sm text-ink-2">{tr(m.noLots)}</p>
        ) : (
          <div className="scrollbar-thin overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[30rem] border-separate border-spacing-0 text-sm" data-testid="ingredient-lots">
              <thead>
                <tr className="text-xs font-semibold text-ink-2 [&>th]:border-b [&>th]:border-line [&>th]:bg-canvas [&>th]:px-3 [&>th]:py-2">
                  <th scope="col" className="text-start">
                    {tr(m.colReceived)}
                  </th>
                  <th scope="col" className="text-start">
                    {tr(m.colExpiry)}
                  </th>
                  <th scope="col" className="ltr:text-end rtl:text-start">
                    {tr(m.colLotQty)}
                  </th>
                  <th scope="col" className="ltr:text-end rtl:text-start">
                    {tr(m.valueOmr)}
                  </th>
                  <th scope="col" className="text-start">
                    {tr(m.colSource)}
                  </th>
                </tr>
              </thead>
              <tbody className="[&>tr:last-child>td]:border-b-0 [&>tr>td]:border-b [&>tr>td]:border-line [&>tr>td]:px-3 [&>tr>td]:py-2">
                {lots.map((lot) => {
                  const expired = !!lot.expiryDate && lot.expiryDate < today;
                  return (
                    <tr key={lot.id} className={cn(expired && 'bg-bad-soft/40')}>
                      <td className="tabular whitespace-nowrap">{date(lot.receivedAt)}</td>
                      <td>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {lot.expiryDate ? (
                            <ExpiryBadge date={lot.expiryDate} warnDays={EXPIRY_ALERT_DAYS} criticalDays={1} showDate size="sm" />
                          ) : (
                            <span className="text-ink-2">{tr(m.noExpiry)}</span>
                          )}
                          {lot === firstUsable && lots.length > 1 ? (
                            <Badge tone="accent" size="sm">
                              {tr(m.useFirst)}
                            </Badge>
                          ) : null}
                        </span>
                      </td>
                      <td className="tabular ltr:text-end rtl:text-start">
                        <Qty value={lot.qty} unit={row.unit} />
                      </td>
                      <td className="tabular ltr:text-end rtl:text-start">
                        <Money value={ingredientCost(lot.qty, row.costMilli)} plain />
                      </td>
                      <td>{source(lot)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <ChartCard
        title={tr(m.usageTitle)}
        subtitle={tr(m.usageSubtitle)}
        table={{ headers: [tr(m.usageDay), tr(m.usageSeries)], rows: usage.map((day) => [date(day.date), qtyString(day.qty, row.unit, lang)]) }}
        footer={tr(m.usageNote)}
      >
        <BarChart data={chartData} series={chartSeries} height={200} valueFormat={(value) => num(value, value < 10 && !Number.isInteger(value) ? 1 : 0)} tooltipFormat={chartFormat} ariaLabel={tr(m.usageAria, { name: L(row) })} legend={false} />
      </ChartCard>

      <Section title={tr(m.movementsHeading)}>
        {movements.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-4 py-4 text-center text-sm text-ink-2">{tr(m.movementsEmpty)}</p>
        ) : (
          <>
            <ul className="divide-y divide-line rounded-lg border border-line" data-testid="ingredient-movements">
              {movements.slice(0, MOVEMENT_LIMIT).map((movement) => {
                const look = MOVEMENT_LOOK[movement.kind];
                return (
                  <li key={movement.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Badge tone={look.tone} icon={look.icon} size="sm">
                          {tr(MOVEMENT_LABELS[movement.kind])}
                        </Badge>
                        <span className="tabular text-[13px] text-ink-2">
                          {movement.kind === 'sale' || movement.kind === 'restock' ? date(movement.date) : `${date(movement.at)} ${time(movement.at)}`}
                        </span>
                      </span>
                      <p className="mt-1 text-[13px] text-ink-2">
                        {movementDetail(movement)}
                        {movement.by ? <span className="text-ink-3">{` (${staffName(movement.by, lang)})`}</span> : null}
                      </p>
                    </div>
                    <Qty value={movement.qty} unit={row.unit} signed className={cn('font-medium', movement.qty < 0 ? 'text-ink' : 'text-good')} />
                  </li>
                );
              })}
            </ul>
            {movements.length > MOVEMENT_LIMIT ? <p className="mt-2 text-[13px] text-ink-2">{tr(m.movementsMore, { n: MOVEMENT_LIMIT })}</p> : null}
          </>
        )}
      </Section>

      <Section title={tr(m.usedInHeading)}>
        {uses.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-4 py-4 text-center text-sm text-ink-2">{tr(m.usedInEmpty)}</p>
        ) : (
          <ul className="grid gap-x-6 sm:grid-cols-2" data-testid="ingredient-uses">
            {uses.map((use) => {
              const name = lang === 'ar' ? use.name_ar : use.name_en;
              const detail = lang === 'ar' ? use.detail_ar : use.detail_en;
              return (
                <li key={use.key} className="flex items-baseline justify-between gap-3 border-b border-line py-2 text-sm">
                  <span className="min-w-0">
                    {use.kind === 'item' && canOpenKitchenLead ? (
                      <Link
                        to={`${path('recipes')}?item=${encodeURIComponent(use.id)}${use.sizeId ? `&size=${encodeURIComponent(use.sizeId)}` : ''}`}
                        className="font-medium text-accent-ink underline-offset-2 hover:underline"
                      >
                        {name}
                      </Link>
                    ) : (
                      <span className="font-medium">{name}</span>
                    )}
                    {detail ? <span className="text-ink-2">{` (${detail})`}</span> : null}
                    {use.kind === 'option' ? (
                      <Badge size="sm" className="ms-2">
                        {tr(m.usedAddon)}
                      </Badge>
                    ) : null}
                    {use.retired ? (
                      <Badge size="sm" tone="warn" className="ms-2">
                        {tr(m.offMenu)}
                      </Badge>
                    ) : null}
                  </span>
                  <Qty value={use.qty} unit={row.unit} signed={use.qty < 0} className="shrink-0 text-ink-2" />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {canOpenKitchenLead ? (
        <div className="flex flex-wrap gap-2">
          <LinkButton to={path('recipes')} icon={CookingPot} variant="ghost" size="sm">
            {tr(m.recipesTitle)}
          </LinkButton>
          <LinkButton to={path('restock')} icon={FileInput} variant="ghost" size="sm">
            {tr(m.restockTitle)}
          </LinkButton>
        </div>
      ) : null}
    </div>
  );
}
