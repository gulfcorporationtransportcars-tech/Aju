import { beforeEach, describe, expect, it } from 'vitest';
import { claimBookkeeping } from '../lib/deviceStore';

const STAMP = 'darwas:v1:rev:ledger';
const COPY = 'darwas:v1:live:ledger';
const WORLD = 'darwas:v1:bookkeeping-world';

describe('claimBookkeeping: revision stamps belong to one copy of the data', () => {
  beforeEach(() => localStorage.clear());

  it('leaves a browser that has only known device mode exactly as it is', () => {
    localStorage.setItem(STAMP, '4:w:1');
    localStorage.setItem('darwas:v1:settings', '{}');
    claimBookkeeping('device');
    expect(localStorage.getItem(STAMP)).toBe('4:w:1');
    expect(localStorage.getItem(WORLD)).toBeNull();
  });

  it('drops the stamps of another copy when the page now works on a server, and keeps its own afterwards', () => {
    localStorage.setItem(STAMP, '400:w:1');
    localStorage.setItem(COPY, 'x');
    localStorage.setItem('darwas:v1:settings', '{"state":{}}');
    claimBookkeeping('server:abc');
    expect(localStorage.getItem(STAMP)).toBeNull();
    expect(localStorage.getItem(COPY)).toBeNull();
    expect(localStorage.getItem('darwas:v1:settings')).toBe('{"state":{}}');
    localStorage.setItem(STAMP, '2:w:5');
    claimBookkeeping('server:abc');
    expect(localStorage.getItem(STAMP)).toBe('2:w:5');
    // A restored backup is another generation; device mode again is another copy too.
    claimBookkeeping('server:def');
    expect(localStorage.getItem(STAMP)).toBeNull();
    localStorage.setItem(STAMP, '1:w:9');
    claimBookkeeping('device');
    expect(localStorage.getItem(STAMP)).toBeNull();
    expect(localStorage.getItem(WORLD)).toBeNull();
  });
});
