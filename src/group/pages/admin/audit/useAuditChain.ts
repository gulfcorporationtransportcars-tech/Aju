/**
 * The entries the audit screen works on. Normally that is the live trail;
 * once the device has moved older entries into archive segments, the owner can
 * bring them back on screen, and the chain then runs from the first archived
 * entry to the latest live one.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadAuditArchive, useAudit, useAuditArchives, useAuditEntries, type AuditArchiveInfo, type AuditEntry } from '@/core/audit';

export type ArchiveStatus =
  /** Nothing has been archived on this device. */
  | 'none'
  /** There is an archive; it is not on screen. */
  | 'idle'
  | 'loading'
  | 'loaded'
  /** A segment is missing or unreadable. */
  | 'error';

export interface AuditChain {
  /** Entries on screen, in chain order (oldest first). */
  chain: readonly AuditEntry[];
  /** Hash that precedes the first entry of `chain`. */
  anchorHash: string;
  archives: readonly AuditArchiveInfo[];
  archiveStatus: ArchiveStatus;
  /** Entries held in the archive segments. */
  archivedCount: number;
  /** First entry of the live trail, if any. */
  firstLive: AuditEntry | undefined;
  showArchive: () => void;
  hideArchive: () => void;
}

interface Loaded {
  /** How many segments were read; a new segment makes the copy stale. */
  segments: number;
  entries: AuditEntry[];
}

export function useAuditChain(): AuditChain {
  const live = useAuditEntries();
  const liveAnchor = useAudit((state) => state.anchorHash);
  const archives = useAuditArchives();
  const [wanted, setWanted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  const hasArchive = archives.length > 0;
  const current = loaded !== null && loaded.segments === archives.length;

  useEffect(() => {
    if (!wanted || !hasArchive || current) return;
    let cancelled = false;
    setFailed(false);
    Promise.all(archives.map((archive) => loadAuditArchive(archive.index)))
      .then((parts) => {
        if (!cancelled) setLoaded({ segments: archives.length, entries: parts.flat() });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [wanted, hasArchive, current, archives, attempt]);

  const showArchive = useCallback(() => {
    setWanted(true);
    setAttempt((value) => value + 1);
  }, []);
  const hideArchive = useCallback(() => {
    setWanted(false);
    setLoaded(null);
    setFailed(false);
  }, []);

  const shown = wanted && hasArchive && loaded !== null ? loaded : null;
  const chain = useMemo(() => {
    if (!shown) return live;
    // An entry archived while this copy was on screen is in both lists for a moment: keep the archived one.
    const lastArchived = shown.entries[shown.entries.length - 1]?.seq ?? 0;
    return [...shown.entries, ...live.filter((entry) => entry.seq > lastArchived)];
  }, [shown, live]);

  const archiveStatus: ArchiveStatus = !hasArchive ? 'none' : !wanted ? 'idle' : failed ? 'error' : shown && current ? 'loaded' : 'loading';

  return {
    chain,
    anchorHash: shown && archives[0] ? archives[0].anchorHash : liveAnchor,
    archives,
    archiveStatus,
    archivedCount: archives.reduce((sum, archive) => sum + archive.count, 0),
    firstLive: live[0],
    showArchive,
    hideArchive,
  };
}
