/**
 * Document numbering: gap-free, per-prefix, per-fiscal-year sequences
 * (`WB-2026-00042`, `INV-2026-00017`, …).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { currentFiscalYear } from './date';
import { persistConfig, syncAcrossTabs } from './lib/persist';

interface NumberingState {
  /** Last issued sequence per `<prefix>-<year>` key. */
  counters: Record<string, number>;
}

export const useNumbering = create<NumberingState>()(
  persist(() => ({ counters: {} as Record<string, number> }), persistConfig<NumberingState>('numbering', { version: 1 })),
);

// Two windows on one device (a POS and a second till, a dispatcher and an
// accountant) share the sequences, so no number is issued twice.
syncAcrossTabs(useNumbering);

/** Read the counters another window may have just advanced (storage is synchronous). */
function refreshCounters(): void {
  try {
    void useNumbering.persist.rehydrate();
  } catch {
    /* keep the in-memory counters */
  }
}

const keyOf = (prefix: string, year: number) => `${prefix}-${year}`;

export function formatDocNumber(prefix: string, year: number, seq: number, pad = 5): string {
  return `${prefix}-${year}-${String(seq).padStart(pad, '0')}`;
}

/** Issue the next number for a document prefix, e.g. `nextDocNumber('WB')` → `WB-2026-00043`. */
export function nextDocNumber(prefix: string, opts: { year?: number; pad?: number } = {}): string {
  const year = opts.year ?? currentFiscalYear();
  const key = keyOf(prefix, year);
  refreshCounters();
  const next = (useNumbering.getState().counters[key] ?? 0) + 1;
  useNumbering.setState((s) => ({ counters: { ...s.counters, [key]: next } }));
  return formatDocNumber(prefix, year, next, opts.pad);
}

/** Preview the number the next document will receive without consuming it. */
export function peekDocNumber(prefix: string, opts: { year?: number; pad?: number } = {}): string {
  const year = opts.year ?? currentFiscalYear();
  const next = (useNumbering.getState().counters[keyOf(prefix, year)] ?? 0) + 1;
  return formatDocNumber(prefix, year, next, opts.pad);
}

/**
 * Make sure a sequence is at least `seq` (used after loading seed documents so
 * new documents continue after the seeded ones). Never lowers a counter.
 */
export function ensureDocSequence(prefix: string, seq: number, year: number = currentFiscalYear()): void {
  const key = keyOf(prefix, year);
  const current = useNumbering.getState().counters[key] ?? 0;
  if (seq > current) useNumbering.setState((s) => ({ counters: { ...s.counters, [key]: seq } }));
}
