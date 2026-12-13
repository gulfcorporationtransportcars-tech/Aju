/**
 * Integrity banner: recomputes the SHA-256 hash chain of the whole history —
 * every archive segment kept on the device, then the live trail — and says
 * whether it is intact, or which entry first fails. It re-runs when entries
 * are appended or archived, and on demand.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { GENESIS_HASH, useAudit, useAuditArchives, verifyAuditChain, verifyAuditHistory, type ChainVerification } from '@/core/audit';
import { nowISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import type { ISODateTime } from '@/core/types';
import { Alert, Button, useToast } from '@/core/ui';
import { countText, ENTRY_COUNT, SEGMENT_COUNT } from '../shared/count';
import { shortHash } from './lib';
import { m } from './messages';

/** Long enough for a manual check to be seen running. */
const MANUAL_CHECK_MS = 450;
/** How long the trail must stay unchanged before it is verified again by itself. */
const RECHECK_QUIET_MS = 1200;

interface Check {
  result: ChainVerification;
  at: ISODateTime;
}

/** The whole history; if the archive cannot be walked at all, at least the live trail. */
async function verifyEverything(): Promise<ChainVerification> {
  try {
    return await verifyAuditHistory();
  } catch {
    return verifyAuditChain();
  }
}

export function IntegrityBanner() {
  const { tr, lang, time, num } = useI18n();
  const toast = useToast();
  const entries = useAudit((state) => state.entries);
  const anchorHash = useAudit((state) => state.anchorHash);
  const archives = useAuditArchives();
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  /** Only the latest verification may report: an older one can finish after a newer one started. */
  const run = useRef(0);

  // Verify on arrival, then again once the trail has been quiet for a moment after it grew, was archived or was
  // replaced by another window: a till posting receipts in the next window must not re-hash the history each time.
  const verified = useRef(false);
  useEffect(() => {
    const id = ++run.current;
    const wait = window.setTimeout(
      () => {
        void verifyEverything().then((result) => {
          if (run.current !== id) return;
          verified.current = true;
          setCheck({ result, at: nowISO() });
        });
      },
      verified.current ? RECHECK_QUIET_MS : 0,
    );
    return () => window.clearTimeout(wait);
  }, [entries, anchorHash, archives]);

  useEffect(
    () => () => {
      run.current += 1;
      window.clearTimeout(timer.current);
    },
    [],
  );

  const verifyNow = useCallback(() => {
    setBusy(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const id = ++run.current;
      void verifyEverything().then((result) => {
        if (run.current !== id) return;
        setCheck({ result, at: nowISO() });
        setBusy(false);
        if (result.valid) {
          toast.success(tr(m.verifiedToast, { entries: countText(result.checked, ENTRY_COUNT, lang) }), { id: 'audit-verify' });
        } else {
          toast.error(tr(m.brokenToast, { seq: num(result.brokenAtSeq ?? 0) }), { id: 'audit-verify' });
        }
      });
    }, MANUAL_CHECK_MS);
  }, [toast, tr, lang, num]);

  const action = (
    <Button icon={ShieldCheck} loading={busy} onClick={verifyNow} data-testid="verify-chain">
      {tr(m.verifyNow)}
    </Button>
  );
  const explanation = <p className="mt-1.5 max-w-4xl">{tr(m.appendOnly)}</p>;

  if (!check) {
    return (
      <Alert tone="neutral" icon={ShieldQuestion} title={tr(m.checking)} action={action} className="mb-5">
        {explanation}
      </Alert>
    );
  }

  const { result } = check;
  const first = entries[0];
  const last = entries[entries.length - 1];
  const checkedAt = tr(m.checkedAt, { time: time(check.at) });
  const archivedCount = archives.reduce((sum, archive) => sum + archive.count, 0);

  if (!result.valid) {
    const seq = num(result.brokenAtSeq ?? 0);
    return (
      <div data-testid="integrity-banner" data-state="broken" className="mb-5">
        <Alert tone="bad" icon={ShieldAlert} title={tr(m.chainBroken, { seq })} action={action}>
          <p>
            {tr(m.chainBrokenBody, { seq })} <span className="whitespace-nowrap">{checkedAt}</span>
          </p>
          {explanation}
        </Alert>
      </div>
    );
  }

  if (!last || !first) {
    return (
      <div data-testid="integrity-banner" data-state="empty" className="mb-5">
        <Alert tone="info" icon={ShieldCheck} title={tr(m.chainEmpty)} action={action}>
          <p>{tr(m.chainEmptyBody)}</p>
          {explanation}
        </Alert>
      </div>
    );
  }

  return (
    <div data-testid="integrity-banner" data-state="verified" className="mb-5">
      <Alert
        tone="good"
        icon={ShieldCheck}
        title={tr(m.chainVerified, { entries: countText(result.checked, ENTRY_COUNT, lang) })}
        action={action}
      >
        <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span>
            {tr(m.lastEntry, { seq: num(last.seq) })}{' '}
            <code className="num font-mono text-[13px] text-ink" title={last.hash} data-testid="last-hash">
              {shortHash(last.hash)}
            </code>
            .
          </span>
          <span>{checkedAt}</span>
        </p>
        {archives.length > 0 ? (
          <p className="mt-1" data-testid="banner-archive-note">
            {tr(m.archiveVerified, { entries: countText(archivedCount, ENTRY_COUNT, lang), segments: countText(archives.length, SEGMENT_COUNT, lang) })}
          </p>
        ) : anchorHash !== GENESIS_HASH ? (
          <p className="mt-1">{tr(m.archiveNote, { seq: num(first.seq) })}</p>
        ) : null}
        {explanation}
      </Alert>
    </div>
  );
}
