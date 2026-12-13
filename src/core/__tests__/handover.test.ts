import { describe, expect, it } from 'vitest';
import {
  applyDelta,
  builtOn,
  decodeHandover,
  diffValues,
  encodeHandover,
  formatRevision,
  HANDOVER_LIMITS,
  handoverSize,
  handoverTail,
  isNewerRevision,
  nextHandover,
  parseRevision,
  resolveHandover,
  withdrawalOf,
  type HandoverRecord,
} from '../lib/handover';

/** Small deterministic generator, so a failure can be replayed. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('revisions', () => {
  it('round-trips and rejects anything else', () => {
    const raw = formatRevision(12, 'mxl5orzub6', 1797124698994);
    expect(raw).toBe('12:mxl5orzub6:1797124698994');
    expect(parseRevision(raw)).toEqual({ n: 12, window: 'mxl5orzub6', at: 1797124698994 });
    for (const bad of [null, undefined, '', '12', '12:w', 'x:w:1', '1:w w:1', '1:w:1:1', '{"state":1}', '-1:w:1', '1.5:w:1']) {
      expect(parseRevision(bad as string | null)).toBeNull();
    }
  });

  it('orders writes by count, then by window, the same way round for everyone', () => {
    expect(isNewerRevision('2:a:1', '1:z:9')).toBe(true);
    expect(isNewerRevision('1:z:9', '2:a:1')).toBe(false);
    // Two windows that wrote the same count: exactly one of them is the later one.
    expect(isNewerRevision('3:b:1', '3:a:2')).toBe(true);
    expect(isNewerRevision('3:a:2', '3:b:1')).toBe(false);
    expect(isNewerRevision('3:a:1', '3:a:1')).toBe(false);
    // Any revision is later than none; nothing is later than a revision when it is not one itself.
    expect(isNewerRevision('1:a:1', null)).toBe(true);
    expect(isNewerRevision('1:a:1', 'garbage')).toBe(true);
    expect(isNewerRevision(null, null)).toBe(false);
    expect(isNewerRevision(null, '1:a:1')).toBe(false);
    expect(isNewerRevision('garbage', '1:a:1')).toBe(false);
    // Counts compare as numbers, not as text.
    expect(isNewerRevision('10:a:1', '9:a:1')).toBe(true);
  });

  it('orders the revision that takes a write back directly after that write', () => {
    const withdrawn = withdrawalOf('6:mxl5a:100', 250)!;
    expect(withdrawn).toBe('6:mxl5a-:250');
    expect(parseRevision(withdrawn)).toEqual({ n: 6, window: 'mxl5a-', at: 250 });
    // Later than the write it withdraws, so every window that took the write takes the withdrawal …
    expect(isNewerRevision(withdrawn, '6:mxl5a:100')).toBe(true);
    // … earlier than a write any other window made at the same count (ids that order after it, also by a longer id) …
    expect(isNewerRevision('6:mxl5b:100', withdrawn)).toBe(true);
    expect(isNewerRevision('6:mxl5a0:100', withdrawn)).toBe(true);
    // … and, like the write itself, later than the writes of windows whose id orders before.
    expect(isNewerRevision(withdrawn, '6:mxl4z:100')).toBe(true);
    expect(isNewerRevision('7:a:1', withdrawn)).toBe(true);
    expect(withdrawalOf('not-a-revision', 1)).toBeNull();
  });

  it('tells whether a revision was built on another', () => {
    // Written on top of mine, directly or further down the line.
    expect(builtOn('5:a:1', '5:a:1')).toBe(true);
    expect(builtOn('6:b:1', '5:a:1')).toBe(true);
    // Written on something older than mine, on a sibling of mine, or on nothing at all: without mine.
    expect(builtOn('4:b:1', '5:a:1')).toBe(false);
    expect(builtOn('5:b:1', '5:a:1')).toBe(false);
    expect(builtOn(null, '5:a:1')).toBe(false);
  });
});

describe('value deltas', () => {
  it('finds what an appended record changed', () => {
    const base = JSON.stringify({ state: { entries: Array.from({ length: 2000 }, (_, i) => ({ seq: i, memo: `قيد ${i}` })), anchor: 'x' }, version: 1 });
    const parsed = JSON.parse(base) as { state: { entries: unknown[] } };
    parsed.state.entries.push({ seq: 2000, memo: 'جديد' });
    const next = JSON.stringify(parsed);
    const delta = diffValues(base, next);
    expect(delta.middle.length).toBeLessThan(60);
    expect(delta.prefix + delta.suffix).toBeGreaterThan(base.length - 60);
    expect(applyDelta(base, delta)).toBe(next);
  });

  it('rebuilds the new value exactly, whatever changed (random edits, Arabic, emoji)', () => {
    const next = random(20261213);
    const alphabet = ['a', 'b', '{', '"', '\n', ' ', 'ق', 'ي', 'د', '😀', '🇴🇲', '\ud83d', '\ude00', '0'];
    const text = (length: number) => Array.from({ length }, () => alphabet[Math.floor(next() * alphabet.length)]!).join('');
    for (let round = 0; round < 400; round++) {
      const base = text(Math.floor(next() * 300));
      let changed = base;
      for (let edit = Math.floor(next() * 4); edit >= 0; edit--) {
        const at = Math.floor(next() * (changed.length + 1));
        const cut = Math.floor(next() * 12);
        changed = changed.slice(0, at) + text(Math.floor(next() * 12)) + changed.slice(Math.min(changed.length, at + cut));
      }
      const delta = diffValues(base, changed);
      expect(delta.prefix + delta.suffix).toBeLessThanOrEqual(Math.min(base.length, changed.length));
      expect(applyDelta(base, delta)).toBe(changed);
    }
  });

  it('compares long values chunk by chunk and still lands on the exact character', () => {
    const base = 'x'.repeat(50_000) + 'A' + 'y'.repeat(50_000);
    const changed = 'x'.repeat(50_000) + 'BB' + 'y'.repeat(50_000);
    expect(diffValues(base, changed)).toEqual({ prefix: 50_000, suffix: 50_000, middle: 'BB' });
    expect(diffValues(base, base)).toEqual({ prefix: base.length, suffix: 0, middle: '' });
    expect(diffValues('', 'abc')).toEqual({ prefix: 0, suffix: 0, middle: 'abc' });
    expect(diffValues('abc', '')).toEqual({ prefix: 0, suffix: 0, middle: '' });
    // A repeated run must not be counted twice (start and end overlapping).
    expect(applyDelta('aaaa', diffValues('aaaa', 'aaaaa'))).toBe('aaaaa');
    expect(applyDelta('aaaaa', diffValues('aaaaa', 'aaa'))).toBe('aaa');
  });

  it('never cuts a surrogate pair in two', () => {
    // The two emoji share their first half; only the second half differs.
    const base = 'ab😀cd';
    const changed = 'ab😁cd';
    const delta = diffValues(base, changed);
    expect(delta).toEqual({ prefix: 2, suffix: 2, middle: '😁' });
    // … and the same at the start of the kept end.
    const tail = diffValues('ab😀', 'ab🨀');
    expect(tail).toEqual({ prefix: 2, suffix: 0, middle: '🨀' });
    expect(applyDelta('ab😀', tail)).toBe('ab🨀');
  });
});

describe('hand-over copies', () => {
  const records: HandoverRecord[] = [
    { kind: 'full', rev: '5:a:100', parent: '4:b:99', value: 'line one\nline two {"state":1}' },
    { kind: 'delta', rev: '6:a:101', base: '5:a:100', baseLength: 29, length: 29, prefix: 9, suffix: 11, middle: 'line 2 x!' },
    { kind: 'gone', rev: '7:b:102', parent: '6:a:101' },
    { kind: 'full', rev: '8:b:103', parent: null, value: '' },
  ];

  it('round-trips through text, bodies with line breaks included', () => {
    const text = encodeHandover(records);
    expect(text.startsWith('darwas-handover 1\n')).toBe(true);
    expect(decodeHandover(text)).toEqual(records);
    expect(decodeHandover(encodeHandover([]))).toEqual([]);
    expect(handoverTail(records)).toBe('8:b:103');
    expect(handoverTail([])).toBeNull();
    expect(handoverSize(records)).toBe(29 + 9);
  });

  it('reads nothing from text that is not a hand-over copy, or that was cut short', () => {
    const text = encodeHandover(records);
    expect(decodeHandover(null)).toBeNull();
    expect(decodeHandover('{"state":{},"version":1}')).toBeNull();
    expect(decodeHandover(text.slice(0, -1))).toBeNull();
    expect(decodeHandover(text.slice(0, 40))).toBeNull();
    expect(text).toContain('F 5:a:100 4:b:99 29\n');
    expect(text).toContain('X 7:b:102 6:a:101\n');
    expect(text).toContain('F 8:b:103 - 0\n');
    expect(decodeHandover(text.replace('F 5:a:100 4:b:99 29', 'F 5:a:100 4:b:99 28'))).toBeNull();
    expect(decodeHandover(text.replace('F 5:a:100 4:b:99 29', 'F 5:a:100 nobody 29'))).toBeNull();
    expect(decodeHandover(text.replace('X 7:b:102', 'X not-a-revision'))).toBeNull();
    expect(decodeHandover(text.replace('D 6:a:101', 'Q 6:a:101'))).toBeNull();
  });

  it('follows a chain from what a window holds to its end', () => {
    const v5 = 'x'.repeat(40);
    const v6 = `${v5}6`;
    const v7 = `${v6}7`;
    const chain: HandoverRecord[] = [
      { kind: 'delta', rev: '6:a:1', base: '5:a:0', baseLength: 40, length: 41, ...diffValues(v5, v6) },
      { kind: 'delta', rev: '7:b:2', base: '6:a:1', baseLength: 41, length: 42, ...diffValues(v6, v7) },
    ];
    // One step behind, two steps behind, already there, somewhere else.
    expect(resolveHandover(chain, { rev: '6:a:1', value: v6 })).toEqual({ rev: '7:b:2', value: v7, from: '6:a:1' });
    expect(resolveHandover(chain, { rev: '5:a:0', value: v5 })).toEqual({ rev: '7:b:2', value: v7, from: '5:a:0' });
    expect(resolveHandover(chain, { rev: '7:b:2', value: v7 })).toBeNull();
    expect(resolveHandover(chain, { rev: '4:a:0', value: 'older' })).toBeNull();
    expect(resolveHandover(chain, { rev: null, value: null })).toBeNull();
    // The right revision but not the value it should have: refused, never patched.
    expect(resolveHandover(chain, { rev: '5:a:0', value: 'x'.repeat(39) })).toBeNull();
    // A chain with a missing link is not followed across the gap.
    expect(resolveHandover([chain[0]!, { ...chain[1]!, base: '6:z:1' } as HandoverRecord], { rev: '5:a:0', value: v5 })).toBeNull();
  });

  it('starts from a whole value however far behind the window is', () => {
    const chain: HandoverRecord[] = [
      { kind: 'full', rev: '5:a:0', parent: '4:c:0', value: 'whole' },
      { kind: 'delta', rev: '6:a:1', base: '5:a:0', baseLength: 5, length: 6, ...diffValues('whole', 'whole!') },
    ];
    // `from` says what the whole value was written on top of, so the window can tell whether that included its own write.
    expect(resolveHandover(chain, { rev: null, value: null })).toEqual({ rev: '6:a:1', value: 'whole!', from: '4:c:0' });
    expect(resolveHandover(chain, { rev: '2:q:0', value: 'ancient' })).toEqual({ rev: '6:a:1', value: 'whole!', from: '4:c:0' });
    expect(resolveHandover([{ kind: 'gone', rev: '9:a:0', parent: '8:a:0' }], { rev: '8:a:0', value: 'x' })).toEqual({ rev: '9:a:0', value: null, from: '8:a:0' });
    expect(resolveHandover([], { rev: '8:a:0', value: 'x' })).toBeNull();
  });

  describe('what a write leaves behind', () => {
    const limits = { fullLimit: 100, chainLimit: 60, hardLimit: 300, maxAgeMs: 3000 };
    const big = (fill: string, length = 150) => fill.repeat(length);

    it('hands a small value over whole, and a removal as a removal', () => {
      expect(nextHandover(null, { rev: '1:a:10', value: 'small', baseRev: null, baseValue: null }, 10, limits)).toEqual([{ kind: 'full', rev: '1:a:10', parent: null, value: 'small' }]);
      expect(nextHandover(null, { rev: '2:a:11', value: null, baseRev: '1:a:10', baseValue: 'small' }, 11, limits)).toEqual([{ kind: 'gone', rev: '2:a:11', parent: '1:a:10' }]);
    });

    it('hands a large value over as its change, continuing the chain it starts from', () => {
      const v1 = big('a');
      const v2 = `${v1}+2`;
      const v3 = `${v2}+3`;
      const first = nextHandover(null, { rev: '2:a:10', value: v2, baseRev: '1:a:9', baseValue: v1 }, 10, limits)!;
      expect(first).toEqual([{ kind: 'delta', rev: '2:a:10', base: '1:a:9', baseLength: 150, length: 152, prefix: 150, suffix: 0, middle: '+2' }]);
      const second = nextHandover(first, { rev: '3:b:20', value: v3, baseRev: '2:a:10', baseValue: v2 }, 20, limits)!;
      expect(second.map((record) => record.rev)).toEqual(['2:a:10', '3:b:20']);
      expect(resolveHandover(second, { rev: '1:a:9', value: v1 })).toEqual({ rev: '3:b:20', value: v3, from: '1:a:9' });
      // A chain that does not end where this write starts is not continued.
      const apart = nextHandover(first, { rev: '9:b:20', value: v3, baseRev: '8:c:19', baseValue: v2 }, 20, limits)!;
      expect(apart.map((record) => record.rev)).toEqual(['9:b:20']);
    });

    it('drops the oldest links when the chain grows too large or too old', () => {
      let value = big('a');
      let rev = '1:a:0';
      let chain: HandoverRecord[] | null = null;
      for (let n = 2; n <= 8; n++) {
        const next = `${value}${'z'.repeat(20)}`;
        const nextRev = `${n}:a:${n * 10}`;
        chain = nextHandover(chain, { rev: nextRev, value: next, baseRev: rev, baseValue: value }, n * 10, limits);
        value = next;
        rev = nextRev;
      }
      // 60 characters: three links of 20.
      expect(chain!.map((record) => record.rev)).toEqual(['6:a:60', '7:a:70', '8:a:80']);
      const later = nextHandover(chain, { rev: '9:a:5000', value: `${value}!`, baseRev: rev, baseValue: value }, 5000, limits)!;
      expect(later.map((record) => record.rev)).toEqual(['9:a:5000']);
    });

    it('falls back to the whole value when the change is too large, and to nothing when that is too large as well', () => {
      const v1 = big('a');
      const rewritten = big('b');
      expect(nextHandover(null, { rev: '2:a:1', value: rewritten, baseRev: '1:a:0', baseValue: v1 }, 1, limits)).toEqual([{ kind: 'full', rev: '2:a:1', parent: '1:a:0', value: rewritten }]);
      // New to this window: nothing to describe a change from.
      expect(nextHandover(null, { rev: '1:a:1', value: v1, baseRev: null, baseValue: null }, 1, limits)).toEqual([{ kind: 'full', rev: '1:a:1', parent: null, value: v1 }]);
      expect(nextHandover(null, { rev: '2:a:1', value: big('b', 301), baseRev: '1:a:0', baseValue: v1 }, 1, limits)).toBeNull();
      expect(nextHandover(null, { rev: '1:a:1', value: big('b', 301), baseRev: null, baseValue: null }, 1, limits)).toBeNull();
    });

    it('has room, by default, for a store of a megabyte and never asks for more than localStorage can give', () => {
      expect(HANDOVER_LIMITS.fullLimit).toBeLessThan(HANDOVER_LIMITS.chainLimit);
      expect(HANDOVER_LIMITS.hardLimit).toBeGreaterThanOrEqual(1_000_000);
      expect(HANDOVER_LIMITS.hardLimit).toBeLessThan(2_500_000);
    });
  });
});
