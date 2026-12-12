import { beforeEach, describe, expect, it } from 'vitest';
import { STORAGE_PREFIX } from '../lib/persist';
import { ensureDocSequence, nextDocNumber, peekDocNumber, useNumbering } from '../numbering';

const KEY = `${STORAGE_PREFIX}numbering`;

describe('numbering', () => {
  beforeEach(() => {
    localStorage.clear();
    useNumbering.setState({ counters: {} });
  });

  it('issues gap-free numbers per prefix and fiscal year', () => {
    expect(nextDocNumber('WB', { year: 2026 })).toBe('WB-2026-00001');
    expect(nextDocNumber('WB', { year: 2026 })).toBe('WB-2026-00002');
    expect(nextDocNumber('INV', { year: 2026 })).toBe('INV-2026-00001');
    expect(nextDocNumber('WB', { year: 2027 })).toBe('WB-2027-00001');
    expect(peekDocNumber('WB', { year: 2026 })).toBe('WB-2026-00003');
  });

  it('never lowers a sequence', () => {
    ensureDocSequence('RC', 40, 2026);
    ensureDocSequence('RC', 12, 2026);
    expect(nextDocNumber('RC', { year: 2026 })).toBe('RC-2026-00041');
  });

  it('continues after a number issued by another window on the same device', () => {
    expect(nextDocNumber('RC', { year: 2026 })).toBe('RC-2026-00001');
    // Another window issued 00002 and 00003 and saved them; this window has not heard yet.
    const saved = JSON.parse(localStorage.getItem(KEY)!);
    saved.state.counters['RC-2026'] = 3;
    localStorage.setItem(KEY, JSON.stringify(saved));
    expect(nextDocNumber('RC', { year: 2026 })).toBe('RC-2026-00004');
  });

  it('picks up another window through the storage event', () => {
    nextDocNumber('ORD', { year: 2026 });
    const saved = JSON.parse(localStorage.getItem(KEY)!);
    saved.state.counters['ORD-2026'] = 9;
    localStorage.setItem(KEY, JSON.stringify(saved));
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    expect(peekDocNumber('ORD', { year: 2026 })).toBe('ORD-2026-00010');
  });
});
