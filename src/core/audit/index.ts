/**
 * Immutable audit trail.
 *
 * Append-only and tamper-evident: every entry stores the SHA-256 hash of the
 * previous entry, so editing or deleting any historical record breaks the
 * chain and is detected by `verifyAuditChain`. There is deliberately no update
 * or delete API.
 *
 * ```ts
 * audit({
 *   action: 'approve', entity: 'requisition', entityId: req.number, workspace: 'construction',
 *   summary: { en: `Approved requisition ${req.number}`, ar: `اعتماد طلب المواد ${req.number}` },
 *   meta: { total: req.total },
 * });
 * ```
 *
 * Nothing is ever dropped. The store holds the live trail (the most recent
 * entries, in memory); once it passes {@link AUDIT_LIVE_LIMIT} entries the
 * oldest {@link AUDIT_ARCHIVE_SIZE} move into an archive segment kept on the
 * device (`darwas:v1:archive:audit-<n>`), and the store keeps a one-line
 * record of each segment. The hash chain runs unbroken from the first
 * segment through the live trail: `verifyAuditHistory()` checks all of it,
 * `verifyAuditChain()` the live trail alone.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { nowISO } from '../date';
import { COLD_PREFIX, getCold, putCold } from '../lib/deviceStore';
import { persistConfig, refreshFromOtherWindows, syncAcrossTabs } from '../lib/persist';
import { sha256 } from '../lib/sha256';
import type { ISODateTime, Msg, WorkspaceId } from '../types';

export type AuditAction =
  | 'login'
  | 'login_failed'
  | 'logout'
  | 'switch_workspace'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'post'
  | 'payment'
  | 'status'
  | 'void'
  | 'discount'
  | 'stock'
  | 'shift'
  | 'print'
  | 'export'
  | 'settings'
  | 'user_admin'
  | 'reset';

export interface AuditActor {
  id: string;
  name_en: string;
  name_ar: string;
  role: string;
}

export type AuditMeta = Record<string, string | number | boolean | null>;

export interface AuditEntry {
  seq: number;
  at: ISODateTime;
  actorId: string;
  actorName_en: string;
  actorName_ar: string;
  actorRole: string;
  workspace: WorkspaceId | 'system';
  action: AuditAction;
  /** What kind of record was touched: `trip`, `invoice`, `user`, `pos_order` … */
  entity: string;
  /** Human-readable identifier of the record (document number, plate, employee id). */
  entityId?: string;
  summary_en: string;
  summary_ar: string;
  meta?: AuditMeta;
  prevHash: string;
  hash: string;
}

export interface AuditEvent {
  action: AuditAction;
  entity: string;
  entityId?: string;
  summary: Msg;
  /** Defaults to the signed-in user's active workspace. */
  workspace?: WorkspaceId | 'system';
  meta?: AuditMeta;
  /** Defaults to the signed-in user. */
  actor?: AuditActor;
  /** Only for seeding historical demo data. */
  at?: ISODateTime;
}

/** What the store remembers about one archive segment (the entries themselves are on the device, not in memory). */
export interface AuditArchiveInfo {
  /** 1 for the oldest segment. */
  index: number;
  fromSeq: number;
  toSeq: number;
  fromAt: ISODateTime;
  toAt: ISODateTime;
  count: number;
  /** Hash that precedes the segment's first entry. */
  anchorHash: string;
  /** Hash of the segment's last entry — the anchor of whatever follows it. */
  lastHash: string;
}

/** An archive segment as stored on the device: its record plus its entries. */
interface AuditArchiveSegment extends AuditArchiveInfo {
  entries: AuditEntry[];
}

interface AuditState {
  /** The live trail, oldest first. */
  entries: AuditEntry[];
  /** Hash that precedes the first live entry: the genesis hash, or the last hash of the newest archive segment. */
  anchorHash: string;
  seededKeys: string[];
  /** One record per archive segment, oldest first. */
  archives: AuditArchiveInfo[];
}

export const GENESIS_HASH = '0'.repeat(64);
/** The live trail is archived once it holds more than this many entries … */
export const AUDIT_LIVE_LIMIT = 4000;
/** … this many of the oldest entries at a time. */
export const AUDIT_ARCHIVE_SIZE = 800;
/** After the device refused a segment, wait this long before trying again. */
const ARCHIVE_RETRY_MS = 30_000;

const SYSTEM_ACTOR: AuditActor = { id: 'system', name_en: 'System', name_ar: 'النظام', role: 'system' };
const NO_ARCHIVES: AuditArchiveInfo[] = [];

export const useAudit = create<AuditState>()(
  persist(
    (): AuditState => ({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] }),
    persistConfig<AuditState>('audit', { version: 1 }),
  ),
);
syncAcrossTabs(useAudit);

/** Trails saved before archiving existed have no `archives` field. */
const archivesOf = (state: AuditState): AuditArchiveInfo[] => state.archives ?? NO_ARCHIVES;
const archiveKey = (index: number) => `${COLD_PREFIX}audit-${index}`;

type ContextResolver = () => { actor?: AuditActor; workspace?: WorkspaceId };
let resolveContext: ContextResolver = () => ({});

/** Registered by the auth module so audit entries know who is signed in. */
export function setAuditContextResolver(resolver: ContextResolver): void {
  resolveContext = resolver;
}

function digest(entry: Omit<AuditEntry, 'hash'>): string {
  return sha256(
    JSON.stringify([
      entry.prevHash,
      entry.seq,
      entry.at,
      entry.actorId,
      entry.actorRole,
      entry.workspace,
      entry.action,
      entry.entity,
      entry.entityId ?? '',
      entry.summary_en,
      entry.summary_ar,
      entry.meta ? Object.keys(entry.meta).sort().map((k) => [k, entry.meta![k]]) : [],
    ]),
  );
}

function buildEntry(event: AuditEvent, prev: { seq: number; hash: string }): AuditEntry {
  const context = resolveContext();
  const actor = event.actor ?? context.actor ?? SYSTEM_ACTOR;
  const base: Omit<AuditEntry, 'hash'> = {
    seq: prev.seq + 1,
    at: event.at ?? nowISO(),
    actorId: actor.id,
    actorName_en: actor.name_en,
    actorName_ar: actor.name_ar,
    actorRole: actor.role,
    workspace: event.workspace ?? context.workspace ?? 'system',
    action: event.action,
    entity: event.entity,
    ...(event.entityId !== undefined ? { entityId: event.entityId } : {}),
    summary_en: event.summary.en,
    summary_ar: event.summary.ar,
    ...(event.meta ? { meta: event.meta } : {}),
    prevHash: prev.hash,
  };
  return Object.freeze({ ...base, hash: digest(base) });
}

function appendAll(events: readonly AuditEvent[], extra?: Partial<AuditState>): AuditEntry[] {
  const created: AuditEntry[] = [];
  useAudit.setState((state) => {
    const last = state.entries[state.entries.length - 1];
    const archived = archivesOf(state);
    let prev = last
      ? { seq: last.seq, hash: last.hash }
      : { seq: archived.length ? archived[archived.length - 1]!.toSeq : 0, hash: state.anchorHash };
    const entries = [...state.entries];
    for (const event of events) {
      const entry = buildEntry(event, prev);
      entries.push(entry);
      created.push(entry);
      prev = { seq: entry.seq, hash: entry.hash };
    }
    return { ...state, ...extra, entries };
  });
  if (useAudit.getState().entries.length > AUDIT_LIVE_LIMIT) void archiveOverflow();
  return created;
}

/**
 * An entry is chained to the last one: start from what other windows of the
 * device have appended, also when the call does not follow a user action
 * (a timer, the end of an `await`), so the two trails never fork.
 */
const catchUp = (): void => void refreshFromOtherWindows(['audit']);

/** Append one entry to the audit trail. */
export function audit(event: AuditEvent): AuditEntry {
  catchUp();
  return appendAll([event])[0]!;
}

/** Append historical demo entries exactly once (idempotent by `key`). */
export function seedAuditOnce(key: string, events: readonly AuditEvent[]): void {
  catchUp();
  const state = useAudit.getState();
  if (state.seededKeys.includes(key)) return;
  const ordered = [...events].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
  appendAll(ordered, { seededKeys: [...state.seededKeys, key] });
}

/* -------------------------------- archiving ------------------------------- */

let archiving: Promise<void> | null = null;
let archiveRefusedAt: number | null = null;

/**
 * Move the oldest live entries into one archive segment.
 *
 * Crash-safe by order: the segment is written to the device first, and only
 * then does the live trail let go of its entries. If the page dies in
 * between, the next run finds the same oldest entries and the same segment
 * number (it is derived from the stored index) and writes the same segment
 * again, so nothing is lost and nothing is counted twice.
 */
async function archiveOldest(): Promise<void> {
  // Archiving is not started by a user action: look at what other windows have appended (or archived) first.
  refreshFromOtherWindows(['audit']);
  if (useAudit.getState().entries.length <= AUDIT_LIVE_LIMIT) return;
  const state = useAudit.getState();
  const chunk = state.entries.slice(0, AUDIT_ARCHIVE_SIZE);
  const first = chunk[0]!;
  const last = chunk[chunk.length - 1]!;
  const info: AuditArchiveInfo = {
    index: archivesOf(state).length + 1,
    fromSeq: first.seq,
    toSeq: last.seq,
    fromAt: first.at,
    toAt: last.at,
    count: chunk.length,
    anchorHash: state.anchorHash,
    lastHash: last.hash,
  };
  const segment: AuditArchiveSegment = { ...info, entries: chunk };
  await putCold(archiveKey(info.index), JSON.stringify(segment));
  refreshFromOtherWindows(['audit']);
  useAudit.setState((current) => {
    const known = archivesOf(current);
    // The trail changed while the segment was being written (another window archived it first, or the store was
    // replaced): leave it alone. The loop looks again and, if needed, writes the segment that matches.
    const head = current.entries[0];
    if (known.length !== info.index - 1 || current.anchorHash !== info.anchorHash || !head || head.hash !== first.hash) return current;
    return {
      ...current,
      archives: [...known, info],
      anchorHash: info.lastHash,
      entries: current.entries.filter((entry) => entry.seq > info.toSeq),
    };
  });
}

function archiveOverflow(): Promise<void> {
  if (archiving) return archiving;
  // Shortly after a refusal: do not hammer a full device with every new entry.
  if (archiveRefusedAt !== null && Math.abs(Date.now() - archiveRefusedAt) < ARCHIVE_RETRY_MS) return Promise.resolve();
  const run = async (): Promise<void> => {
    try {
      while (useAudit.getState().entries.length > AUDIT_LIVE_LIMIT) await archiveOldest();
      archiveRefusedAt = null;
    } catch {
      // The device refused the segment. Nothing was dropped: the entries stay in the live trail until it takes one.
      archiveRefusedAt = Date.now();
    }
  };
  archiving = run().finally(() => {
    archiving = null;
  });
  return archiving;
}

/** Resolves once any archiving in progress has finished (segments written, live trail shortened). Never rejects. */
export function auditArchiveSettled(): Promise<void> {
  return archiving ?? Promise.resolve();
}

/** The archive segments of this device, oldest first. Synchronous: read from the index the store keeps. */
export function listAuditArchives(): AuditArchiveInfo[] {
  return [...archivesOf(useAudit.getState())];
}

/** Reactive {@link listAuditArchives}. */
export function useAuditArchives(): AuditArchiveInfo[] {
  return useAudit(archivesOf);
}

/**
 * The entries of one archive segment, oldest first. Rejects when the device
 * no longer has the segment or cannot read it — an archived segment never
 * goes missing in normal operation, so treat that as an integrity failure.
 */
export async function loadAuditArchive(index: number): Promise<AuditEntry[]> {
  const raw = await getCold(archiveKey(index));
  if (raw === null) throw new Error(`Audit archive ${index} is not on this device`);
  let segment: Partial<AuditArchiveSegment> | null;
  try {
    segment = JSON.parse(raw) as Partial<AuditArchiveSegment> | null;
  } catch {
    segment = null;
  }
  if (!segment || !Array.isArray(segment.entries)) throw new Error(`Audit archive ${index} cannot be read`);
  return segment.entries;
}

/* ------------------------------- verification ----------------------------- */

export interface ChainVerification {
  valid: boolean;
  checked: number;
  /** Sequence number of the first entry that fails verification. */
  brokenAtSeq?: number;
}

/** Recompute the hash chain of the live trail and report the first inconsistency, if any. */
export function verifyAuditChain(
  entries: readonly AuditEntry[] = useAudit.getState().entries,
  anchorHash: string = useAudit.getState().anchorHash,
): ChainVerification {
  let prevHash = anchorHash;
  let prevSeq: number | null = null;
  for (const entry of entries) {
    const { hash, ...rest } = entry;
    const sequential = prevSeq === null || entry.seq === prevSeq + 1;
    if (!sequential || entry.prevHash !== prevHash || digest(rest) !== hash) {
      return { valid: false, checked: entries.length, brokenAtSeq: entry.seq };
    }
    prevHash = hash;
    prevSeq = entry.seq;
  }
  return { valid: true, checked: entries.length };
}

/** A segment is intact when its chain recomputes from its anchor and it is exactly the range the index recorded. */
function verifySegment(info: AuditArchiveInfo, entries: readonly AuditEntry[]): ChainVerification {
  const chain = verifyAuditChain(entries, info.anchorHash);
  if (!chain.valid) return chain;
  const first = entries[0];
  const last = entries[entries.length - 1];
  if (!first || !last || first.seq !== info.fromSeq) return { valid: false, checked: entries.length, brokenAtSeq: info.fromSeq };
  // Entries cut off the end, or added after it.
  if (last.seq !== info.toSeq || entries.length !== info.count) {
    return { valid: false, checked: entries.length, brokenAtSeq: Math.min(last.seq, info.toSeq) + 1 };
  }
  if (last.hash !== info.lastHash) return { valid: false, checked: entries.length, brokenAtSeq: info.toSeq };
  return { valid: true, checked: entries.length };
}

async function verifyArchive(info: AuditArchiveInfo): Promise<ChainVerification> {
  let entries: AuditEntry[];
  try {
    entries = await loadAuditArchive(info.index);
  } catch {
    return { valid: false, checked: 0, brokenAtSeq: info.fromSeq };
  }
  return verifySegment(info, entries);
}

/**
 * Verify one archive segment: recompute its hash chain from its anchor and
 * check that it ends on the hash the index recorded. A segment that is
 * missing, unreadable or unknown to the index is reported as invalid.
 */
export async function verifyAuditArchive(index: number): Promise<ChainVerification> {
  const info = archivesOf(useAudit.getState()).find((archive) => archive.index === index);
  if (!info) return { valid: false, checked: 0 };
  return verifyArchive(info);
}

/**
 * Verify the whole history: every archive segment in order, then the live
 * trail, each one linked to the last hash of the one before it.
 * `checked` counts every entry examined; `segments` is the number of
 * archive segments on record.
 */
export async function verifyAuditHistory(): Promise<ChainVerification & { segments: number }> {
  await auditArchiveSettled();
  const state = useAudit.getState();
  const archives = archivesOf(state);
  const segments = archives.length;
  let checked = 0;
  let previous: AuditArchiveInfo | null = null;
  for (const info of archives) {
    const linked = previous
      ? info.index === previous.index + 1 && info.fromSeq === previous.toSeq + 1 && info.anchorHash === previous.lastHash
      : // A history that starts at entry 1 starts at the genesis hash. (A trail trimmed by an earlier version starts later.)
        info.index === 1 && (info.fromSeq !== 1 || info.anchorHash === GENESIS_HASH);
    if (!linked) return { valid: false, checked, brokenAtSeq: info.fromSeq, segments };
    const result = await verifyArchive(info);
    checked += result.checked;
    if (!result.valid) return { valid: false, checked, brokenAtSeq: result.brokenAtSeq ?? info.fromSeq, segments };
    previous = info;
  }
  const head = state.entries[0];
  if (previous && (state.anchorHash !== previous.lastHash || (head !== undefined && head.seq !== previous.toSeq + 1))) {
    return { valid: false, checked: checked + state.entries.length, brokenAtSeq: head?.seq ?? previous.toSeq + 1, segments };
  }
  const live = verifyAuditChain(state.entries, state.anchorHash);
  return {
    valid: live.valid,
    checked: checked + live.checked,
    ...(live.brokenAtSeq !== undefined ? { brokenAtSeq: live.brokenAtSeq } : {}),
    segments,
  };
}

/** Reactive list of audit entries (the live trail), oldest first. */
export function useAuditEntries(): AuditEntry[] {
  return useAudit((s) => s.entries);
}

// A trail left over the limit (the page closed before a segment was written) is archived on the next start.
if (useAudit.getState().entries.length > AUDIT_LIVE_LIMIT) void archiveOverflow();
