/**
 * Revisions and hand-over copies — how two windows of one device stay in
 * step without waiting for the database.
 *
 * The device database is the store of record, but a write reaches it (and
 * then the other windows) a few milliseconds after the store changed. In
 * that gap a second window could act on what it still holds and overwrite
 * the first window's change wholesale. `localStorage` is the one storage two
 * windows can read synchronously, so every write of a database key also
 * leaves there:
 *
 *  - its revision, `<n>:<window id>:<epoch ms>` — `n` is one more than the
 *    revision the writing window held, so a revision is "later" only when it
 *    was built on more history; revisions order the writes of a key across
 *    windows (by `n`, then by window id). A write computed on stale state
 *    therefore never replaces a newer one: it loses, on every window and in
 *    the database; and
 *  - a short-lived hand-over copy another window can take the new value from.
 *
 * A store can be megabytes while `localStorage` holds about five million
 * characters for everything, so a hand-over copy of a large value is not the
 * value itself but what changed since the revision before it (stores change
 * by a few records at a time). Copies of consecutive revisions are kept as a
 * short chain, so a window that is one or several steps behind can catch up.
 *
 * Everything here is pure; `deviceStore.ts` owns the storage.
 */

/* --------------------------------- revisions ------------------------------ */

export interface Revision {
  /** Counts the writes of one key on this device. */
  n: number;
  /** The window that wrote it. */
  window: string;
  /** When it was written (epoch milliseconds). */
  at: number;
}

export function formatRevision(n: number, window: string, at: number): string {
  return `${n}:${window}:${at}`;
}

/**
 * The revision that takes a write back: it counts the same as the write it
 * withdraws and orders directly after it. Against a write another window
 * made at the same count it orders exactly as the withdrawn write did (the
 * window ids differ before the `-`): a write that beat the withdrawn one
 * beats the withdrawal too, and one that lost to it still loses.
 */
export function withdrawalOf(rev: string, at: number): string | null {
  const parsed = parseRevision(rev);
  return parsed ? formatRevision(parsed.n, `${parsed.window}-`, at) : null;
}

/**
 * Whether a value derived from the value at revision `from` was built on the
 * value at `mine`. `from` is what the writer held when its tick began. It is
 * `mine` itself: yes. It counts the same as `mine` or less: no — a revision
 * can only be built on revisions that count less, so the writer never held
 * `mine`. It counts more: the writer was further along; whether its history
 * runs through `mine` is not recorded, and it is taken to (the windows in
 * between were told of every step).
 */
export function builtOn(from: string | null, mine: string): boolean {
  if (from === mine) return true;
  const a = parseRevision(from);
  const b = parseRevision(mine);
  return a !== null && b !== null && a.n > b.n;
}

/** `null` for anything that is not a revision. */
export function parseRevision(raw: string | null | undefined): Revision | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{1,15}):([A-Za-z0-9_-]{1,40}):(\d{1,15})$/.exec(raw);
  if (!match) return null;
  return { n: Number(match[1]), window: match[2]!, at: Number(match[3]) };
}

/**
 * Whether `candidate` is a later revision than `than`. No revision at all
 * (`null`, or text that is not one) is older than any revision; two windows
 * that wrote the same `n` are ordered by window id, so every window agrees
 * on the winner.
 */
export function isNewerRevision(candidate: string | null | undefined, than: string | null | undefined): boolean {
  const a = parseRevision(candidate);
  if (!a) return false;
  const b = parseRevision(than);
  if (!b) return true;
  if (a.n !== b.n) return a.n > b.n;
  return a.window > b.window;
}

/* ---------------------------------- deltas -------------------------------- */

export interface ValueDelta {
  /** Characters kept from the start of the base value. */
  prefix: number;
  /** Characters kept from the end of the base value. */
  suffix: number;
  /** What stands between them in the new value. */
  middle: string;
}

const CHUNK = 8192;
const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** What turns `base` into `next`: the longest common start and end, and the text between them. */
export function diffValues(base: string, next: string): ValueDelta {
  const shorter = Math.min(base.length, next.length);
  let prefix = 0;
  // Whole chunks compare at memory speed; only the chunk that differs is walked character by character.
  while (prefix + CHUNK <= shorter && base.slice(prefix, prefix + CHUNK) === next.slice(prefix, prefix + CHUNK)) prefix += CHUNK;
  while (prefix < shorter && base.charCodeAt(prefix) === next.charCodeAt(prefix)) prefix += 1;
  // Never cut a surrogate pair in two: each part must be storable text on its own.
  if (prefix > 0 && isHighSurrogate(base.charCodeAt(prefix - 1))) prefix -= 1;

  const room = shorter - prefix;
  let suffix = 0;
  while (
    suffix + CHUNK <= room &&
    base.slice(base.length - suffix - CHUNK, base.length - suffix) === next.slice(next.length - suffix - CHUNK, next.length - suffix)
  ) {
    suffix += CHUNK;
  }
  while (suffix < room && base.charCodeAt(base.length - suffix - 1) === next.charCodeAt(next.length - suffix - 1)) suffix += 1;
  if (suffix > 0 && isLowSurrogate(base.charCodeAt(base.length - suffix))) suffix -= 1;

  return { prefix, suffix, middle: next.slice(prefix, next.length - suffix) };
}

export function applyDelta(base: string, delta: ValueDelta): string {
  return base.slice(0, delta.prefix) + delta.middle + base.slice(base.length - delta.suffix);
}

/* ------------------------------ hand-over copies -------------------------- */

export type HandoverRecord =
  /** The whole value at `rev`; `parent` is the revision its writer held when it wrote it (`null`: none). */
  | { kind: 'full'; rev: string; parent: string | null; value: string }
  /** The value at `rev`, as a change to the value at revision `base` (which is also its parent). */
  | { kind: 'delta'; rev: string; base: string; baseLength: number; length: number; prefix: number; suffix: number; middle: string }
  /** The key was removed at `rev`. */
  | { kind: 'gone'; rev: string; parent: string | null };

const MAGIC = 'darwas-handover 1';
const UNSIGNED = /^\d{1,15}$/;

/** The text kept in `localStorage`. It can never be mistaken for a saved store (`{"state":…}`). */
export function encodeHandover(records: readonly HandoverRecord[]): string {
  const parts: string[] = [MAGIC, '\n'];
  for (const record of records) {
    if (record.kind === 'full') parts.push(`F ${record.rev} ${record.parent ?? '-'} ${record.value.length}\n`, record.value, '\n');
    else if (record.kind === 'gone') parts.push(`X ${record.rev} ${record.parent ?? '-'}\n`);
    else {
      parts.push(
        `D ${record.rev} ${record.base} ${record.baseLength} ${record.length} ${record.prefix} ${record.suffix} ${record.middle.length}\n`,
        record.middle,
        '\n',
      );
    }
  }
  return parts.join('');
}

/** The records of a hand-over copy, oldest first; `null` when the text is not one (or was cut short). */
export function decodeHandover(raw: string | null | undefined): HandoverRecord[] | null {
  if (typeof raw !== 'string' || !raw.startsWith(`${MAGIC}\n`)) return null;
  const records: HandoverRecord[] = [];
  let at = MAGIC.length + 1;
  const body = (length: number): string | null => {
    if (at + length >= raw.length || raw.charCodeAt(at + length) !== 10) return null;
    const text = raw.slice(at, at + length);
    at += length + 1;
    return text;
  };
  while (at < raw.length) {
    const end = raw.indexOf('\n', at);
    if (end < 0) return null;
    const fields = raw.slice(at, end).split(' ');
    at = end + 1;
    const [kind, rev] = fields;
    if (!rev || !parseRevision(rev)) return null;
    const parentOf = (field: string | undefined): string | null | undefined => (field === '-' ? null : parseRevision(field) ? field : undefined);
    if (kind === 'X' && fields.length === 3 && parentOf(fields[2]) !== undefined) {
      records.push({ kind: 'gone', rev, parent: parentOf(fields[2])! });
    } else if (kind === 'F' && fields.length === 4 && parentOf(fields[2]) !== undefined && UNSIGNED.test(fields[3]!)) {
      const value = body(Number(fields[3]));
      if (value === null) return null;
      records.push({ kind: 'full', rev, parent: parentOf(fields[2])!, value });
    } else if (kind === 'D' && fields.length === 8 && parseRevision(fields[2]) && fields.slice(3).every((field) => UNSIGNED.test(field))) {
      const [baseLength, length, prefix, suffix, size] = fields.slice(3).map(Number) as [number, number, number, number, number];
      const middle = body(size);
      if (middle === null) return null;
      records.push({ kind: 'delta', rev, base: fields[2]!, baseLength, length, prefix, suffix, middle });
    } else {
      return null;
    }
  }
  return records;
}

/** The revision a hand-over copy leads to (that of its last record). */
export function handoverTail(records: readonly HandoverRecord[] | null | undefined): string | null {
  return records && records.length ? records[records.length - 1]!.rev : null;
}

/** Characters of value text a set of records carries. */
export function handoverSize(records: readonly HandoverRecord[]): number {
  let size = 0;
  for (const record of records) size += record.kind === 'full' ? record.value.length : record.kind === 'delta' ? record.middle.length : 0;
  return size;
}

/**
 * Follow a hand-over copy from what a window holds (`have`) to the copy's
 * last revision. Returns that revision and its value (`null` = the key was
 * removed), or `null` when the copy cannot be followed from there: it starts
 * from a revision the window does not hold, or it is damaged. `from` is the
 * revision the result was derived from: what the window holds when the chain
 * continues from it, otherwise the parent of the whole value it started at.
 * The caller decides whether the result is newer than what it has.
 */
export function resolveHandover(
  records: readonly HandoverRecord[],
  have: { rev: string | null; value: string | null },
): { rev: string; value: string | null; from: string | null } | null {
  // Start at the latest record that stands on its own, or that continues from exactly what the window holds.
  let start = -1;
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i]!;
    if (record.kind !== 'delta' || (have.rev !== null && record.base === have.rev)) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  const first = records[start]!;
  const from = first.kind === 'delta' ? first.base : first.parent;
  let rev = have.rev;
  let value = have.value;
  for (let i = start; i < records.length; i++) {
    const record = records[i]!;
    if (record.kind === 'full') value = record.value;
    else if (record.kind === 'gone') value = null;
    else {
      if (record.base !== rev || value === null || value.length !== record.baseLength) return null;
      if (record.prefix + record.suffix > value.length) return null;
      value = applyDelta(value, record);
      if (value.length !== record.length) return null;
    }
    rev = record.rev;
  }
  return rev === null ? null : { rev, value, from };
}

export interface HandoverLimits {
  /** A value up to this many characters is handed over whole: any window can take it, however far behind it is. */
  fullLimit: number;
  /** A chain of changes may carry this many characters; older links are dropped first. */
  chainLimit: number;
  /** A value that cannot be handed over as a change is handed over whole up to this size, and not at all above it. */
  hardLimit: number;
  /** Links older than this are dropped from a chain (milliseconds). */
  maxAgeMs: number;
}

export const HANDOVER_LIMITS: HandoverLimits = { fullLimit: 200_000, chainLimit: 400_000, hardLimit: 1_200_000, maxAgeMs: 3000 };

/**
 * The hand-over copy to leave for a write: `write.value` at `write.rev`,
 * which replaces `write.baseValue` at `write.baseRev` (both `null` when the
 * key is new to this window). `previous` is the copy as this window last
 * read or wrote it; its chain is continued when it ends where this write
 * starts. Returns `null` when the value is too large to hand over at all —
 * the other windows then wait for the broadcast.
 */
export function nextHandover(
  previous: readonly HandoverRecord[] | null | undefined,
  write: {
    rev: string;
    value: string | null;
    baseRev: string | null;
    baseValue: string | null;
    /** What the writer held when its tick began, if that is not `baseRev` (several writes of the key in one tick). */
    from?: string | null;
  },
  now: number,
  limits: HandoverLimits = HANDOVER_LIMITS,
): HandoverRecord[] | null {
  const { rev, value } = write;
  const parent = write.from === undefined ? write.baseRev : write.from;
  if (value === null) return [{ kind: 'gone', rev, parent }];
  if (value.length <= limits.fullLimit) return [{ kind: 'full', rev, parent, value }];
  if (write.baseRev !== null && write.baseValue !== null) {
    const delta = diffValues(write.baseValue, value);
    if (delta.middle.length <= limits.chainLimit) {
      const link: HandoverRecord = { kind: 'delta', rev, base: write.baseRev, baseLength: write.baseValue.length, length: value.length, ...delta };
      const chain = previous && handoverTail(previous) === write.baseRev ? [...previous] : [];
      let budget = limits.chainLimit - delta.middle.length;
      // Keep the most recent links that fit and are young enough; a window further behind waits for the broadcast.
      let keepFrom = chain.length;
      for (let i = chain.length - 1; i >= 0; i--) {
        const record = chain[i]!;
        const size = handoverSize([record]);
        const age = now - (parseRevision(record.rev)?.at ?? 0);
        if (size > budget || age > limits.maxAgeMs) break;
        budget -= size;
        keepFrom = i;
      }
      return [...chain.slice(keepFrom), link];
    }
  }
  return value.length <= limits.hardLimit ? [{ kind: 'full', rev, parent, value }] : null;
}
