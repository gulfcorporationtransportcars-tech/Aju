/**
 * Server mode only, for the owner: where the office server keeps the data, the latest backup, "Back up now" and
 * "Download backup" (the latest one, as a .json.gz file that `restore-backup.cjs` can put back).
 */
import { useCallback, useEffect, useState } from 'react';
import { DatabaseBackup, Download, FolderOpen, History } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { backupDownloadUrl, serverBackupNow, serverBackups, type BackupStatus } from '@/core/server/api';
import { Alert, Button, buttonClasses, Panel, useToast } from '@/core/ui';
import { formatSize } from './lib';
import { sm } from './serverMessages';

const KIND = { daily: sm.kind_daily, start: sm.kind_start, stop: sm.kind_stop, manual: sm.kind_manual } as const;

export function ServerPanel() {
  const { tr, dateTime, num } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await serverBackups());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const backUp = async () => {
    setWorking(true);
    try {
      await serverBackupNow();
      toast.success(tr(sm.backedUp), { id: 'server-backup' });
      await load();
    } catch {
      toast.error(tr(sm.backupFailed), { id: 'server-backup' });
    } finally {
      setWorking(false);
    }
  };

  const latest = status?.latest ?? null;
  return (
    <Panel
      id="server"
      title={tr(sm.title)}
      subtitle={tr(sm.subtitle)}
      actions={
        <>
          <Button size="sm" icon={DatabaseBackup} loading={working} onClick={() => void backUp()} disabled={!status?.enabled} data-testid="server-backup-now">
            {tr(sm.backupNow)}
          </Button>
          {latest ? (
            <a href={backupDownloadUrl(latest.name)} download={latest.name} className={buttonClasses({ size: 'sm' })} data-testid="server-backup-download">
              <Download className="size-4 shrink-0" aria-hidden="true" />
              <span>{tr(sm.download)}</span>
            </a>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm" data-testid="server-panel">
        {failed ? <Alert tone="bad">{tr(sm.loadFailed)}</Alert> : null}
        {status?.lastError ? <Alert tone="bad">{tr(sm.lastError, { error: status.lastError })}</Alert> : null}
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <FolderOpen className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-ink-2">{tr(sm.dataFolder)}</dt>
              <dd className="num break-all text-ink" data-testid="server-data-dir">
                {status?.dataDir ?? ''}
              </dd>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <History className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-ink-2">{tr(sm.lastBackup)}</dt>
              <dd className="text-ink" data-testid="server-last-backup">
                {latest ? (
                  <>
                    <span className="num">{dateTime(latest.createdAt)}</span>
                    <span className="block text-[13px] text-ink-3">
                      {tr(KIND[latest.kind])}, <span className="num">{formatSize(latest.size)}</span>
                    </span>
                  </>
                ) : (
                  tr(sm.never)
                )}
              </dd>
            </div>
          </div>
        </dl>
        {status ? (
          <p className="text-[13px] text-ink-2">
            {tr(sm.count, { n: num(status.backups.length) })}. <span className="num break-all">{status.backupDir}</span>
          </p>
        ) : null}
        <p className="text-[13px] text-ink-2">{tr(sm.restoreHint)}</p>
      </div>
    </Panel>
  );
}
