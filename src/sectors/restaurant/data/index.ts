/**
 * Data layer of the Restaurants & Cafés sector (S28) — import everything a
 * screen needs from `@/sectors/restaurant/data`.
 *
 * ```ts
 * import { useRestaurantQuery, tableStates, openOrder, addLine, payOrder, errorMessage, RESTAURANT_ROLES } from '@/sectors/restaurant/data';
 * ```
 *
 *  - `store`       `useRestaurant` / `useRestaurantQuery` (the data set) and every business action — the only
 *                  writers. Actions return `Result<T, ErrorCode>`, enforce roles and manager approval, post to the
 *                  group ledger and write the audit trail. An action either happens completely or not at all,
 *                  and never overwrites what another window (the kitchen display, a second till) just saved.
 *  - `selectors`   pure derived data: floor map, KDS tickets, recipe costing, inventory alerts, shift totals and
 *                  Z-report, sales analytics, peak-hour heatmap, compliance alerts.
 *  - `pricing`     pure arithmetic: line prices, `orderTotals`, tenders and change, quick-cash buttons, even
 *                  split, ingredient cost rates (`costMilliFromPack`, `ingredientCost`), and whether voiding an
 *                  order needs a manager (`orderNeedsVoidApproval`).
 *  - `sales`       period helpers (`lastDays`, `todayPeriod`, `monthToDate`) and the sales-fact types.
 *  - `stock`       recipe explosion and first-expiry-first-out stock arithmetic (the shelf never goes negative;
 *                  a sale beyond the records is carried as `shortQty`).
 *  - `messages`    bilingual labels of every enumeration, the sector vocabulary (`rc`) and `errorMessage(code)`.
 *  - `permissions` which roles may do what (`RESTAURANT_ROLES`, `canDo`).
 *  - `ledger`      the sector's group-ledger categories (`LEDGER`) and document prefixes.
 *  - `seed`        the pre-configured Branch 1, the demo menu and the demo environment builder.
 *  - `types`       the domain model.
 */
export * from './types';
export * from './errors';
export * from './ledger';
export * from './pricing';
export * from './selectors';
export * from './store';
export * from './messages';
export {
  lastDays,
  todayPeriod,
  monthToDate,
  datesOf,
  inPeriod,
  isSale,
  netSalesOf,
  modeIndex,
  type DayTotals,
} from './sales';
export {
  findRecipe,
  optionRecipe,
  portionUsage,
  lineUsage,
  stockRow,
  costLookup,
  usageCost,
  consumeStock,
  receiveStock,
  returnStock,
  countStock,
  bookQty,
  shortOf,
  expiredLots,
  type Usage,
} from './stock';
export {
  BRANCH1_ID,
  SEED_VAT,
  MONTHLY,
  baseRestaurantData,
  liveRestaurantData,
  emptyRestaurantData,
  buildRestaurantSeed,
  restaurantBaselineLedger,
  type RestaurantSeed,
} from './seed';
export { SEED_HISTORY_DAYS, HOUR_WEIGHTS, WEEKDAY_FACTOR, buildSeedHistory } from './history';
export { SEED_CATEGORIES, SEED_MODIFIER_GROUPS, SEED_ITEMS, categoryId, itemId, modifierGroupId, optionId } from './menu.seed';
export { SEED_INGREDIENTS, ingredientId } from './ingredients.seed';
export { starterTables } from './rules/admin';
