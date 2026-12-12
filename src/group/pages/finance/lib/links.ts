/** Links between the finance screens (and into the group ledger explorer). */
import type { LedgerKind } from '@/core/ledger';
import type { SectorId } from '@/core/types';
import type { DateRange } from './period';

export interface LedgerLinkFilter {
  sector?: SectorId;
  category?: string;
  kind?: LedgerKind;
  range?: DateRange;
  ref?: string;
}

/** Query string of the ledger explorer for a set of filters: `sector=…&category=…&from=…&to=…`. */
export function ledgerQuery(filter: LedgerLinkFilter): string {
  const params = new URLSearchParams();
  if (filter.sector) params.set('sector', filter.sector);
  if (filter.kind) params.set('kind', filter.kind);
  if (filter.category) params.set('category', filter.category);
  if (filter.range) {
    params.set('from', filter.range.from);
    params.set('to', filter.range.to);
  }
  if (filter.ref) params.set('ref', filter.ref);
  return params.toString();
}

/** `base?query`, or just `base` when there is nothing to add. */
export function withQuery(base: string, query: string): string {
  return query ? `${base}?${query}` : base;
}
