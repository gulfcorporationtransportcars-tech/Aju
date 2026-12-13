/**
 * Pure derived-data functions for every logistics KPI and report.
 *
 * All selectors take the store data explicitly (plus `now` / `today` where
 * time matters) and return new values, so they are trivially testable — and
 * must NOT be passed straight to `useLogistics(selector)`, which would return
 * a new array on every render. Use `useLogisticsQuery` instead:
 *
 * ```ts
 * const delayed = useLogisticsQuery((data) => delayedTrips(data));
 * const aging = useLogisticsQuery((data) => receivablesAging(data));
 * ```
 */
export * from './selectors/shared';
export * from './selectors/operations';
export * from './selectors/fleet';
export * from './selectors/finance';
export * from './selectors/dashboard';
export * from './selectors/integrity';
export * from './selectors/coverage';
