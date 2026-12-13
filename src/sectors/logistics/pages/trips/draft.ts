/**
 * The unsaved new-shipment form, kept for the signed-in person in this
 * browser window (`sessionStorage`), so a reload or a wander to another
 * screen does not lose thirty fields of typing. Saving or cancelling the
 * shipment discards it.
 */
import type { ISODateTime } from '@/core/types';

/** Bumped whenever the shape of the form changes: an older draft is then ignored rather than half-restored. */
const DRAFT_VERSION = 1;

export interface StoredDraft<T> {
  state: T;
  savedAt: ISODateTime;
}

/** Storage key of one person's new-shipment draft. */
export function tripDraftKey(userId: string | null | undefined): string | null {
  return userId ? `darwas:v1:logistics:trip-draft:${userId}` : null;
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** The saved draft, when there is one of this version that `isState` accepts. */
export function readDraft<T>(key: string | null, isState: (value: unknown) => value is T): StoredDraft<T> | null {
  if (!key) return null;
  try {
    const raw = storage()?.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { v, state, savedAt } = parsed as { v?: unknown; state?: unknown; savedAt?: unknown };
    if (v !== DRAFT_VERSION || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt)) || !isState(state)) return null;
    return { state, savedAt };
  } catch {
    return null;
  }
}

/** Keep the form as it stands now. A full or refused storage only loses the draft, never the form. */
export function writeDraft<T>(key: string | null, state: T, now: number = Date.now()): void {
  if (!key) return;
  try {
    storage()?.setItem(key, JSON.stringify({ v: DRAFT_VERSION, savedAt: new Date(now).toISOString(), state }));
  } catch {
    /* the draft is a convenience: nothing else depends on it */
  }
}

export function clearDraft(key: string | null): void {
  if (!key) return;
  try {
    storage()?.removeItem(key);
  } catch {
    /* nothing to clear */
  }
}
