/**
 * Logistics store: the persisted state hook plus every business action.
 *
 * Actions are plain functions (not methods on the store), mirroring the core
 * `auth` / `ledger` modules: call them from event handlers, check the
 * `Result`, and map an error code to a message with `errorMessage(code)`.
 *
 * ```ts
 * const result = dispatchTrip(trip.id);
 * if (!result.ok) toast.error(tr(errorMessage(result.error)));
 * ```
 *
 * Every action checks the signed-in user's role (`LOGISTICS_ROLES`), so the
 * rules hold even if a screen forgets to hide a button.
 */
export { useLogistics, useLogisticsQuery, getLogistics, emptyLogisticsData, seedLogisticsData } from './state';
export { LOGISTICS_ROLES, can as canDo, type LogisticsPermission } from './actions/shared';
export * from './actions/trips';
export * from './actions/fleet';
export * from './actions/billing';
