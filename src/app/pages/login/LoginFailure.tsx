/**
 * Why a sign-in attempt was refused, announced as an alert. A lock counts down
 * its remaining seconds and clears itself when the lock is over.
 */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CircleX } from 'lucide-react';
import { lockSecondsRemaining, type LoginError } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { m as shell } from '@/core/layout/messages';
import { useNow } from '@/core/lib/hooks';
import type { WorkspaceId } from '@/core/types';
import { INVALID_PIN, LOGIN_ERRORS, m, secondsText } from './messages';

export interface Failure {
  code: LoginError;
  via: 'password' | 'pin';
  /** What the lock is keyed on in the auth module: the typed identifier, or the PIN pad. */
  lockId: string;
  /** Attempt counter, so a repeated failure is announced again. */
  attempt: number;
}

export interface LoginFailureProps {
  failure: Failure;
  workspace: WorkspaceId;
  /** Called once the lock has run out. */
  onUnlock: () => void;
}

export function LoginFailure({ failure, workspace, onUnlock }: LoginFailureProps) {
  const { tr } = useI18n();
  return (
    <div
      role="alert"
      data-testid="login-error"
      data-error={failure.code}
      className="flex w-full items-start gap-3 rounded-lg border border-bad/25 bg-bad-soft px-3.5 py-3 text-start text-sm text-ink"
    >
      <CircleX className="mt-0.5 size-[18px] shrink-0 text-bad" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {failure.code === 'locked' ? (
          <LockCountdown workspace={workspace} lockId={failure.lockId} onUnlock={onUnlock} />
        ) : (
          <p>{tr(failure.code === 'invalid_credentials' && failure.via === 'pin' ? INVALID_PIN : LOGIN_ERRORS[failure.code])}</p>
        )}
        {failure.code === 'wrong_department' ? (
          <Link to="/" className="mt-1 inline-block rounded-sm font-medium text-ink underline underline-offset-4">
            {tr(shell.backToSectors)}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function LockCountdown({ workspace, lockId, onUnlock }: { workspace: WorkspaceId; lockId: string; onUnlock: () => void }) {
  const { tr, lang } = useI18n();
  useNow(500);
  const seconds = lockSecondsRemaining(workspace, lockId);
  const over = seconds <= 0;
  useEffect(() => {
    if (over) onUnlock();
  }, [over, onUnlock]);
  return (
    <p>
      {tr(m.lockedLead)}{' '}
      {/* The alert is read once; the ticking number is not re-announced every second. */}
      <strong aria-live="off" data-testid="login-lock-seconds" className="font-semibold whitespace-nowrap">
        {secondsText(seconds, lang)}
      </strong>
      .
    </p>
  );
}
