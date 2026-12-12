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
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { nowISO } from '../date';
import { persistConfig, syncAcrossTabs } from '../lib/persist';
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

interface AuditState {
  entries: AuditEntry[];
  /** Hash that precedes the first retained entry (non-genesis after archival trimming). */
  anchorHash: string;
  seededKeys: string[];
}

export const GENESIS_HASH = '0'.repeat(64);
const MAX_ENTRIES = 4000;
const TRIM_TO = 3200;

const SYSTEM_ACTOR: AuditActor = { id: 'system', name_en: 'System', name_ar: 'النظام', role: 'system' };

export const useAudit = create<AuditState>()(
  persist(
    (): AuditState => ({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] }),
    persistConfig<AuditState>('audit', { version: 1 }),
  ),
);
syncAcrossTabs(useAudit);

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
    let entries = state.entries;
    let anchorHash = state.anchorHash;
    const last = entries[entries.length - 1];
    let prev = last ? { seq: last.seq, hash: last.hash } : { seq: 0, hash: anchorHash };
    const appended = [...entries];
    for (const event of events) {
      const entry = buildEntry(event, prev);
      appended.push(entry);
      created.push(entry);
      prev = { seq: entry.seq, hash: entry.hash };
    }
    entries = appended;
    if (entries.length > MAX_ENTRIES) {
      const cut = entries.length - TRIM_TO;
      anchorHash = entries[cut - 1]!.hash;
      entries = entries.slice(cut);
    }
    return { ...state, ...extra, entries, anchorHash };
  });
  return created;
}

/** Append one entry to the audit trail. */
export function audit(event: AuditEvent): AuditEntry {
  return appendAll([event])[0]!;
}

/** Append historical demo entries exactly once (idempotent by `key`). */
export function seedAuditOnce(key: string, events: readonly AuditEvent[]): void {
  const state = useAudit.getState();
  if (state.seededKeys.includes(key)) return;
  const ordered = [...events].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
  appendAll(ordered, { seededKeys: [...state.seededKeys, key] });
}

export interface ChainVerification {
  valid: boolean;
  checked: number;
  /** Sequence number of the first entry that fails verification. */
  brokenAtSeq?: number;
}

/** Recompute the whole hash chain and report the first inconsistency, if any. */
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

/** Reactive list of audit entries, oldest first. */
export function useAuditEntries(): AuditEntry[] {
  return useAudit((s) => s.entries);
}
