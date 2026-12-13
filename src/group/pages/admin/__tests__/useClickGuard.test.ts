import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { CONFIRMATION_SETTLE_MS, useClickGuard } from '../users/useClickGuard';

describe('confirmation click guard', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ignores the rest of the double click that created the confirmation, and nothing else', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { result } = renderHook(() => useClickGuard());
    const guard = result.current;

    // Before anything is armed every close is answered.
    expect(guard.accepts()).toBe(true);

    guard.arm();
    // The second (or third) click of one gesture lands on "Done": not an answer.
    expect(guard.accepts({ detail: 2 })).toBe(false);
    expect(guard.accepts({ detail: 3 })).toBe(false);
    // An ordinary click is answered at once.
    expect(guard.accepts({ detail: 1 })).toBe(true);
    // A backdrop click or Escape (no click of its own) and a keyboard press (detail 0) wait a moment.
    expect(guard.accepts()).toBe(false);
    expect(guard.accepts({ detail: 0 })).toBe(false);
    now += CONFIRMATION_SETTLE_MS;
    expect(guard.accepts()).toBe(true);
    expect(guard.accepts({ detail: 0 })).toBe(true);
    expect(guard.accepts({ detail: 2 })).toBe(false);
  });
});
