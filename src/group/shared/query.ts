/**
 * Filters, periods and open records kept in the address bar, so a link such
 * as `audit?actor=LG-1002` or `ledger?sector=logistics&category=FUEL` opens a
 * screen already filtered. Shared by every screen of the portal.
 *
 * The router publishes a change to components a moment after it writes it to
 * the address bar, so an update built from the parameters of the last render
 * can drop a change made just before it (clear the filters, then pick a date
 * straight away). Every update here therefore starts from the address bar.
 */
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** The query string as the address bar has it right now. */
export function liveSearchParams(): URLSearchParams {
  return new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
}

/** Change query parameters in place (replacing the history entry), starting from the live address bar. */
export function useQueryUpdate(): (mutate: (params: URLSearchParams) => void) => void {
  const [, setParams] = useSearchParams();
  return useCallback(
    (mutate) => {
      const next = liveSearchParams();
      mutate(next);
      setParams(next, { replace: true });
    },
    [setParams],
  );
}

/** Set (or, with an empty string, remove) query parameters; the rest of the address is kept. */
export type PatchQueryParams = (patch: Record<string, string>) => void;

/** The current query parameters and a function that patches them. */
export function useQueryParams(): [URLSearchParams, PatchQueryParams] {
  const [params] = useSearchParams();
  const update = useQueryUpdate();
  const patch = useCallback<PatchQueryParams>(
    (changes) =>
      update((next) => {
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
      }),
    [update],
  );
  return [params, patch];
}
