/**
 * A strip under the top bar, shown only while the device is refusing to save
 * (storage full, or storage switched off in the browser). It stays until the
 * problem clears: a cashier must not keep ringing up sales that will be lost
 * with the window.
 */
import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
import { translate, useI18n } from '../i18n';
import { subscribeWriteConflicts, useStorageProblem } from '../lib/persist';
import { useSettings } from '../settings';
import { useToast } from '../ui';
import { m } from './messages';

export function StorageNotice() {
  const { tr } = useI18n();
  const problem = useStorageProblem();
  if (!problem) return null;
  return (
    <div
      role="alert"
      data-testid="storage-notice"
      className="no-print flex items-start gap-2.5 border-b border-warn/40 bg-warn-soft px-4 py-2.5 text-[13px] leading-5 text-ink sm:px-6"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
      <p>
        <span className="font-semibold">{tr(problem === 'full' ? m.storageFullTitle : problem === 'offline' ? m.storageOfflineTitle : m.storageOffTitle)}</span>{' '}
        {tr(problem === 'full' ? m.storageFullText : problem === 'offline' ? m.storageOfflineText : m.storageOffText)}
      </p>
    </div>
  );
}

/**
 * When two windows act on the same records at the same instant, one action is taken back whole (never
 * kept in part) and this window is told: say so, so the person repeats it on the current figures.
 */
export function WriteConflictNotice() {
  const toast = useToast();
  useEffect(
    () =>
      subscribeWriteConflicts(() => {
        const lang = useSettings.getState().lang;
        toast.error(translate(m.writeConflictTitle, lang), { id: 'write-conflict', description: translate(m.writeConflictText, lang) });
      }),
    [toast],
  );
  return null;
}
