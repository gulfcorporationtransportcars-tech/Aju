import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  audit,
  AUDIT_ARCHIVE_SIZE,
  AUDIT_LIVE_LIMIT,
  auditArchiveSettled,
  GENESIS_HASH,
  listAuditArchives,
  loadAuditArchive,
  seedAuditOnce,
  useAudit,
  verifyAuditArchive,
  verifyAuditChain,
  verifyAuditHistory,
  type AuditEntry,
  type AuditEvent,
} from '../audit';
import { COLD_PREFIX } from '../lib/deviceStore';

const START = Date.parse('2026-11-01T04:00:00.000Z');
const segmentKey = (index: number) => `${COLD_PREFIX}audit-${index}`;

/** `count` historical events, one minute apart, numbered from `from`. */
function events(count: number, from = 1): AuditEvent[] {
  return Array.from({ length: count }, (_, i) => {
    const n = from + i;
    return {
      action: 'create' as const,
      entity: 'pos_order',
      entityId: `ORD-2026-${String(n).padStart(5, '0')}`,
      workspace: 'restaurant' as const,
      summary: { en: `Order ${n} paid`, ar: `سداد الطلب ${n}` },
      meta: { total: 1000 + n },
      at: new Date(START + n * 60_000).toISOString(),
    };
  });
}

const one = (n: number): AuditEvent => events(1, n)[0]!;
const seqs = (entries: readonly AuditEntry[]) => entries.map((entry) => entry.seq);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

interface StoredSegment {
  index: number;
  fromSeq: number;
  toSeq: number;
  count: number;
  anchorHash: string;
  lastHash: string;
  fromAt: string;
  toAt: string;
  entries: AuditEntry[];
}
const stored = (index: number): StoredSegment => JSON.parse(localStorage.getItem(segmentKey(index))!) as StoredSegment;
const rewrite = (index: number, change: (segment: StoredSegment) => void) => {
  const segment = stored(index);
  change(segment);
  localStorage.setItem(segmentKey(index), JSON.stringify(segment));
};

describe('audit trail — archive, never drop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START + 30 * 86_400_000);
    localStorage.clear();
    useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] }, true);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await auditArchiveSettled();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('keeps everything live up to the limit', async () => {
    seedAuditOnce('bulk', events(AUDIT_LIVE_LIMIT));
    await auditArchiveSettled();
    expect(useAudit.getState().entries).toHaveLength(4000);
    expect(listAuditArchives()).toEqual([]);
    expect(localStorage.getItem(segmentKey(1))).toBeNull();
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4000, segments: 0 });
  });

  it('moves the oldest 800 entries into a segment once the live trail passes 4,000', async () => {
    seedAuditOnce('bulk', events(AUDIT_LIVE_LIMIT));
    const all = [...useAudit.getState().entries];
    all.push(audit(one(4001)));
    // The entry is on record before any archiving has run.
    expect(useAudit.getState().entries).toHaveLength(4001);
    await auditArchiveSettled();

    const { entries, anchorHash } = useAudit.getState();
    expect(AUDIT_ARCHIVE_SIZE).toBe(800);
    expect(seqs(entries)).toEqual(range(801, 4001));
    expect(anchorHash).toBe(all[799]!.hash);

    // The index the store keeps: metadata only.
    expect(listAuditArchives()).toEqual([
      {
        index: 1,
        fromSeq: 1,
        toSeq: 800,
        fromAt: all[0]!.at,
        toAt: all[799]!.at,
        count: 800,
        anchorHash: GENESIS_HASH,
        lastHash: all[799]!.hash,
      },
    ]);
    expect(JSON.stringify(useAudit.getState().archives)).not.toContain('ORD-2026-00001');

    // The segment on the device: the same record plus the entries, untouched.
    const segment = stored(1);
    expect(segment.entries).toEqual(all.slice(0, 800));
    const { entries: _entries, ...header } = segment;
    expect(header).toEqual(listAuditArchives()[0]);
    expect(await loadAuditArchive(1)).toEqual(all.slice(0, 800));

    // Not one entry was dropped.
    expect([...seqs(await loadAuditArchive(1)), ...seqs(entries)]).toEqual(range(1, 4001));
    expect(verifyAuditChain()).toEqual({ valid: true, checked: 3201 });
    expect(await verifyAuditArchive(1)).toEqual({ valid: true, checked: 800 });
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4001, segments: 1 });
  });

  it('keeps one unbroken chain across two segments and the live trail', async () => {
    seedAuditOnce('bulk', events(4805));
    await auditArchiveSettled();

    const [first, second] = listAuditArchives();
    expect(listAuditArchives()).toHaveLength(2);
    expect(first).toMatchObject({ index: 1, fromSeq: 1, toSeq: 800, count: 800, anchorHash: GENESIS_HASH });
    expect(second).toMatchObject({ index: 2, fromSeq: 801, toSeq: 1600, count: 800, anchorHash: first!.lastHash });
    const state = useAudit.getState();
    expect(seqs(state.entries)).toEqual(range(1601, 4805));
    expect(state.anchorHash).toBe(second!.lastHash);
    expect(state.entries[0]!.prevHash).toBe(second!.lastHash);
    expect(stored(2).entries[0]!.prevHash).toBe(stored(1).entries[799]!.hash);

    // Recomputing every hash from the genesis hash through both segments and the live trail agrees.
    const whole = [...(await loadAuditArchive(1)), ...(await loadAuditArchive(2)), ...state.entries];
    expect(verifyAuditChain(whole, GENESIS_HASH)).toEqual({ valid: true, checked: 4805 });
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4805, segments: 2 });

    // The trail carries on from where it was.
    const next = audit(one(4806));
    expect(next.seq).toBe(4806);
    expect(next.prevHash).toBe(state.entries[state.entries.length - 1]!.hash);
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4806, segments: 2 });

    // And archives again when it next passes the limit.
    seedAuditOnce('more', events(795, 4807));
    await auditArchiveSettled();
    expect(listAuditArchives().map((a) => [a.index, a.fromSeq, a.toSeq])).toEqual([
      [1, 1, 800],
      [2, 801, 1600],
      [3, 1601, 2400],
    ]);
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 5601, segments: 3 });
  });

  it('detects tampering inside an archived segment', async () => {
    seedAuditOnce('bulk', events(4805));
    await auditArchiveSettled();
    const pristine = { 1: localStorage.getItem(segmentKey(1))!, 2: localStorage.getItem(segmentKey(2))! };
    const restore = () => {
      localStorage.setItem(segmentKey(1), pristine[1]);
      localStorage.setItem(segmentKey(2), pristine[2]);
    };

    // An edited entry.
    rewrite(1, (segment) => {
      segment.entries[399] = { ...segment.entries[399]!, summary_en: 'Order 400 paid (edited later)' };
    });
    expect(await verifyAuditArchive(1)).toEqual({ valid: false, checked: 800, brokenAtSeq: 400 });
    expect(await verifyAuditArchive(2)).toEqual({ valid: true, checked: 800 });
    expect(await verifyAuditHistory()).toMatchObject({ valid: false, brokenAtSeq: 400, segments: 2 });
    // The live trail on its own still verifies: only the full history shows the damage.
    expect(verifyAuditChain().valid).toBe(true);
    restore();

    // A deleted entry.
    rewrite(2, (segment) => {
      segment.entries.splice(10, 1);
    });
    expect(await verifyAuditArchive(2)).toMatchObject({ valid: false, brokenAtSeq: 812 });
    restore();

    // Entries cut off the end.
    rewrite(1, (segment) => {
      segment.entries.length = 790;
    });
    expect(await verifyAuditArchive(1)).toMatchObject({ valid: false, brokenAtSeq: 791 });
    restore();

    // One segment passed off as another.
    localStorage.setItem(segmentKey(1), pristine[2]);
    expect(await verifyAuditArchive(1)).toMatchObject({ valid: false });
    restore();

    // A segment that is gone, or unreadable.
    localStorage.removeItem(segmentKey(2));
    expect(await verifyAuditArchive(2)).toEqual({ valid: false, checked: 0, brokenAtSeq: 801 });
    expect(await verifyAuditHistory()).toEqual({ valid: false, checked: 800, brokenAtSeq: 801, segments: 2 });
    await expect(loadAuditArchive(2)).rejects.toThrow(/not on this device/);
    localStorage.setItem(segmentKey(2), '{"entries":');
    await expect(loadAuditArchive(2)).rejects.toThrow(/cannot be read/);
    expect(await verifyAuditArchive(2)).toMatchObject({ valid: false });
    restore();

    // A segment the index does not know.
    expect(await verifyAuditArchive(7)).toEqual({ valid: false, checked: 0 });
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4805, segments: 2 });
  });

  it('detects a live trail that no longer follows its last segment', async () => {
    seedAuditOnce('bulk', events(4001));
    await auditArchiveSettled();
    const state = useAudit.getState();
    // The oldest live entries removed, with the anchor moved to hide it.
    useAudit.setState({ entries: state.entries.slice(5), anchorHash: state.entries[4]!.hash });
    expect(verifyAuditChain().valid).toBe(true);
    expect(await verifyAuditHistory()).toMatchObject({ valid: false, brokenAtSeq: 806, segments: 1 });
  });

  it('writes the segment before the live trail lets go, and never counts a segment twice', async () => {
    seedAuditOnce('bulk', events(AUDIT_LIVE_LIMIT));
    audit(one(4001));
    const beforeArchiving = useAudit.getState();
    await auditArchiveSettled();
    const firstRun = localStorage.getItem(segmentKey(1))!;
    expect(listAuditArchives()).toHaveLength(1);

    // The page died after the segment was written but before the shorter live trail was saved:
    // the next start finds the segment on the device and the old, full trail in the store.
    useAudit.setState(beforeArchiving, true);
    expect(listAuditArchives()).toEqual([]);
    audit(one(4002));
    await auditArchiveSettled();

    expect(listAuditArchives()).toHaveLength(1);
    expect(listAuditArchives()[0]).toMatchObject({ index: 1, fromSeq: 1, toSeq: 800, count: 800 });
    expect(localStorage.getItem(segmentKey(1))).toBe(firstRun);
    expect(localStorage.getItem(segmentKey(2))).toBeNull();
    expect(seqs(useAudit.getState().entries)).toEqual(range(801, 4002));
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4002, segments: 1 });
  });

  it('drops nothing when the device refuses the segment, and archives once it takes it', async () => {
    const original = Storage.prototype.setItem;
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.startsWith(COLD_PREFIX)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      original.call(this, key, value);
    });
    seedAuditOnce('bulk', events(4100));
    await auditArchiveSettled();
    expect(listAuditArchives()).toEqual([]);
    expect(useAudit.getState().entries).toHaveLength(4100);
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4100, segments: 0 });

    // It does not hammer a full device with every new entry …
    refuse.mockRestore();
    audit(one(4101));
    await auditArchiveSettled();
    expect(listAuditArchives()).toEqual([]);
    // … but tries again a little later.
    vi.advanceTimersByTime(30_000);
    audit(one(4102));
    await auditArchiveSettled();
    expect(listAuditArchives()).toHaveLength(1);
    expect(seqs(useAudit.getState().entries)).toEqual(range(801, 4102));
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4102, segments: 1 });
  });

  it('leaves the trail alone when it is replaced while a segment is being written', async () => {
    seedAuditOnce('bulk', events(4001));
    // Before the segment write has finished, the store is emptied (a test reset, a restored backup).
    useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] }, true);
    await auditArchiveSettled();
    expect(useAudit.getState()).toEqual({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] });
    const first = audit(one(1));
    expect(first.seq).toBe(1);
    expect(first.prevHash).toBe(GENESIS_HASH);
  });

  it('still seeds once', async () => {
    seedAuditOnce('demo', events(4500));
    seedAuditOnce('demo', events(4500));
    seedAuditOnce('demo', events(10, 9000));
    await auditArchiveSettled();
    expect(useAudit.getState().seededKeys).toEqual(['demo']);
    expect(listAuditArchives()).toHaveLength(1);
    expect(useAudit.getState().entries).toHaveLength(3700);
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4500, segments: 1 });

    seedAuditOnce('other', events(3, 9000));
    expect(useAudit.getState().seededKeys).toEqual(['demo', 'other']);
    expect(useAudit.getState().entries).toHaveLength(3703);
  });

  it('reads a trail saved before archiving existed', async () => {
    // No `archives` field, and an anchor left by the old trimming.
    seedAuditOnce('bulk', events(20));
    const trimmed = useAudit.getState().entries.slice(5);
    useAudit.setState({ entries: trimmed, anchorHash: trimmed[0]!.prevHash, seededKeys: ['bulk'] } as never, true);

    expect(listAuditArchives()).toEqual([]);
    expect(verifyAuditChain()).toEqual({ valid: true, checked: 15 });
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 15, segments: 0 });
    expect(audit(one(21)).seq).toBe(21);

    // Its first segment starts where the old trail starts, and the history still verifies.
    seedAuditOnce('more', events(3990, 22));
    await auditArchiveSettled();
    expect(listAuditArchives()).toHaveLength(1);
    expect(listAuditArchives()[0]).toMatchObject({ index: 1, fromSeq: 6, toSeq: 805, anchorHash: trimmed[0]!.prevHash });
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4006, segments: 1 });
  });
});
