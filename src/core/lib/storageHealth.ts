/**
 * Storage health: one device-wide flag that says whether writes are reaching
 * the device. Every storage path (localStorage, the device database) reports
 * here; `persist.ts` re-exports the readers for the rest of the app.
 */

/**
 * `full`: the device refused a write (quota exceeded, database closed), so
 * recent changes are held in memory only. `unavailable`: storage is disabled
 * (private mode), so nothing survives a reload. `offline` (server mode): the
 * office server cannot be reached, so changes are not being saved.
 */
export type StorageProblem = 'full' | 'unavailable' | 'offline';

let problem: StorageProblem | null = null;
const listeners = new Set<() => void>();

/** Record the current problem (or `null` once writes reach the device again). */
export function reportStorageProblem(next: StorageProblem | null): void {
  if (problem === next) return;
  problem = next;
  listeners.forEach((listener) => listener());
}

/** The current storage problem, or `null` when writes are reaching the device. */
export function storageProblem(): StorageProblem | null {
  return problem;
}

export function subscribeStorageProblem(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
