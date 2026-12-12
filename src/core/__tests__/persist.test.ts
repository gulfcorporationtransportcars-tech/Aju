import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { persistConfig, STORAGE_PREFIX, storageProblem, subscribeStorageProblem } from '../lib/persist';

describe('persist — storage that refuses writes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps the in-memory state, reports the problem, and clears it once writes succeed again', () => {
    const useCounter = create<{ count: number; bump: () => void }>()(
      persist((set) => ({ count: 0, bump: () => set((s) => ({ count: s.count + 1 })) }), persistConfig('persist-test')),
    );
    const key = `${STORAGE_PREFIX}persist-test`;
    const seen: (string | null)[] = [];
    const unsubscribe = subscribeStorageProblem(() => seen.push(storageProblem()));

    useCounter.getState().bump();
    expect(JSON.parse(localStorage.getItem(key)!).state.count).toBe(1);
    expect(storageProblem()).toBeNull();

    const original = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === key) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      original.call(this, k, v);
    });
    expect(() => useCounter.getState().bump()).not.toThrow();
    expect(useCounter.getState().count).toBe(2);
    expect(JSON.parse(localStorage.getItem(key)!).state.count).toBe(1);
    expect(storageProblem()).toBe('full');

    spy.mockRestore();
    useCounter.getState().bump();
    expect(JSON.parse(localStorage.getItem(key)!).state.count).toBe(3);
    expect(storageProblem()).toBeNull();
    expect(seen).toEqual(['full', null]);
    unsubscribe();
  });
});
