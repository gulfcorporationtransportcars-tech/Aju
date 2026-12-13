/**
 * A strip under the top bar, shown only while the device is refusing to save
 * (storage full, or storage switched off in the browser). It stays until the
 * problem clears: a cashier must not keep ringing up sales that will be lost
 * with the window.
 */
import { TriangleAlert } from 'lucide-react';
import { useI18n } from '../i18n';
import { useStorageProblem } from '../lib/persist';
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
        <span className="font-semibold">{tr(problem === 'full' ? m.storageFullTitle : m.storageOffTitle)}</span>{' '}
        {tr(problem === 'full' ? m.storageFullText : m.storageOffText)}
      </p>
    </div>
  );
}
