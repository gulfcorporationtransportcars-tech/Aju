/**
 * Data layer of the Building Materials & Construction division (S42 + S63).
 *
 * Import everything a screen needs from here:
 *
 * ```ts
 * import { useConstruction, createSalesOrder, customerCreditStatus, errorMessage, CAN } from '@/sectors/construction/data';
 * ```
 *
 *  - `store`       `useConstruction` (the data set) and every business action — the only writers.
 *  - `selectors`   pure derived figures: KPIs, aging, budget vs actual, IPC history, retention … and the
 *                  `preview…` functions that show what an action would produce (priced lines, totals with VAT,
 *                  stock cover, credit position) so a form never does arithmetic of its own.
 *  - `calc`        the shared arithmetic behind the rules (line pricing, credit exposure, IPC computation, labour cost …).
 *  - `units`       multi-unit conversion and barcode helpers.
 *  - `messages`    sector vocabulary, status labels and the bilingual text of every error code.
 *  - `permissions` which roles may perform which action (`CAN`).
 *  - `ledger`      the division's group-ledger categories (`LEDGER`).
 *  - `types`       domain types.
 */
export * from './types';
export * from './units';
export * from './calc';
export * from './ledger';
export * from './permissions';
export * from './store';
export * from './selectors';
export * from './messages';
export { WALK_IN_CUSTOMER, WALK_IN_CUSTOMER_ID, emptyConstructionData } from './state';
export { buildSeed, buildLedgerBaseline, type SeedBundle } from './seed';
export { DOC_PREFIXES, type DocPrefix } from './tx';
export type { PaymentError } from './actions/shared';
