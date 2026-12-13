/**
 * Shown once the device has archived older entries: says where the log on
 * screen starts and lets the owner bring the archived entries back into the
 * table, the filters and the CSV export.
 */
import { Archive, ArchiveRestore } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Alert, Button } from '@/core/ui';
import { countText, ENTRY_COUNT } from '../shared/count';
import { m } from './messages';
import type { AuditChain } from './useAuditChain';

export function ArchiveNotice({ audit }: { audit: AuditChain }) {
  const { tr, lang, num } = useI18n();
  const { archives, archiveStatus, archivedCount, firstLive } = audit;
  if (archiveStatus === 'none') return null;

  const oldest = archives[0];
  const newest = archives[archives.length - 1];
  const entries = countText(archivedCount, ENTRY_COUNT, lang);

  if (archiveStatus === 'error') {
    return (
      <div data-testid="archive-notice" data-state="error" className="mb-5">
        <Alert
          tone="bad"
          title={tr(m.archiveErrorTitle)}
          action={
            <Button icon={ArchiveRestore} onClick={audit.showArchive}>
              {tr(m.archiveRetry)}
            </Button>
          }
        >
          {tr(m.archiveErrorBody)}
        </Alert>
      </div>
    );
  }

  if (archiveStatus === 'loaded') {
    return (
      <div data-testid="archive-notice" data-state="loaded" className="mb-5">
        <Alert
          tone="info"
          icon={ArchiveRestore}
          title={tr(m.archiveLoadedTitle)}
          action={
            <Button icon={Archive} onClick={audit.hideArchive} data-testid="archive-hide">
              {tr(m.archiveHide)}
            </Button>
          }
        >
          {tr(m.archiveLoadedBody, { entries })}
        </Alert>
      </div>
    );
  }

  return (
    <div data-testid="archive-notice" data-state={archiveStatus} className="mb-5">
      <Alert
        tone="neutral"
        icon={Archive}
        title={tr(m.archiveTitle)}
        action={
          <Button icon={ArchiveRestore} loading={archiveStatus === 'loading'} onClick={audit.showArchive} data-testid="archive-show">
            {tr(m.archiveLoad)}
          </Button>
        }
      >
        {tr(m.archiveBody, {
          seq: num(firstLive?.seq ?? (newest ? newest.toSeq + 1 : 1)),
          entries,
          from: oldest ? num(oldest.fromSeq) : '',
          to: newest ? num(newest.toSeq) : '',
        })}
      </Alert>
    </div>
  );
}
