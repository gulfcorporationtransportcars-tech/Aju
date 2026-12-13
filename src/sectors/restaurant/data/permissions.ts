/**
 * Who may do what in the restaurant. The store actions enforce these lists;
 * use the same lists in screens: `useHasRole(RESTAURANT_ROLES.payments)`.
 * The super-admin passes every check.
 */
import { getCurrentUser, hasRole, type Role } from '@/core/auth';
import type { Station } from './types';

export const RESTAURANT_ROLES = {
  /** Open orders, add lines, send to the kitchen, print the bill, split, merge, move tables. */
  orders: ['restaurant_manager', 'cashier', 'waiter'],
  /** Take payment and pay out refunds. */
  payments: ['restaurant_manager', 'cashier'],
  /** Open and close the shift, cash drops, pay-ins and pay-outs. */
  shift: ['restaurant_manager', 'cashier'],
  /** Work the hot-kitchen display: start, bump and recall tickets. */
  kitchenKds: ['restaurant_manager', 'chef'],
  /** Work the barista display: start, bump and recall tickets. */
  baristaKds: ['restaurant_manager', 'barista'],
  /** Mark ready tickets as served / handed over. */
  serve: ['restaurant_manager', 'cashier', 'waiter', 'chef', 'barista'],
  /** Log wastage and discard expired stock. */
  wastage: ['restaurant_manager', 'chef', 'barista'],
  /** Mark a menu item sold out (86) or back on. */
  availability: ['restaurant_manager', 'cashier', 'chef', 'barista'],
  /** Edit the menu, its prices and modifier groups (with their add-on recipes). */
  menu: ['restaurant_manager'],
  /** Edit a dish's recipe (bill of materials): the kitchen keeps the recipes it cooks by. */
  recipes: ['restaurant_manager', 'chef'],
  /** Ingredients, supplier payments and stock counts. */
  inventory: ['restaurant_manager'],
  /** Record a supplier delivery (restock invoice): the kitchen receives the goods; paying the supplier is `inventory`. */
  receiving: ['restaurant_manager', 'chef'],
  /** Licences, contracts and health cards. */
  compliance: ['restaurant_manager'],
  /** Branches, floor plans, delivery channels and overhead expenses. */
  admin: ['restaurant_manager'],
  /** Approve discounts, voids and refunds (also by manager PIN at any till). */
  approve: ['restaurant_manager'],
  /** Analytics and reports. */
  reports: ['restaurant_manager'],
} as const satisfies Record<string, readonly Role[]>;

/** A group of actions in `RESTAURANT_ROLES`. */
export type RestaurantPermission = keyof typeof RESTAURANT_ROLES;

/** The permission that covers working a station's display. */
export const stationPermission = (station: Station): RestaurantPermission => (station === 'kitchen' ? 'kitchenKds' : 'baristaKds');

/** Does the signed-in user hold one of the roles for this group of actions? */
export function can(permission: RestaurantPermission): boolean {
  return hasRole(getCurrentUser(), RESTAURANT_ROLES[permission]);
}
