/**
 * Filters and open records kept in the address bar, so a link such as
 * `audit?actor=LG-1002` opens the screen already filtered.
 */
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Set (or, with an empty string, remove) query parameters; the rest of the address is kept. */
export type PatchQueryParams = (patch: Record<string, string>) => void;

export function useQueryParams(): [URLSearchParams, PatchQueryParams] {
  const [params, setParams] = useSearchParams();
  const patch = useCallback<PatchQueryParams>(
    (changes) => {
      // The router re-renders in a transition, so the parameters of the last render can be one change
      // behind (clear the filters, then pick a date straight away). The address bar is always current.
      const next = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setParams(next, { replace: true });
    },
    [setParams],
  );
  return [params, patch];
}
