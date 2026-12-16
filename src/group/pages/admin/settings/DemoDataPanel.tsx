/**
 * Demo data: how much of the device each data store uses (as the device store reports it), where the device
 * keeps them, and the reset to a fresh demo environment.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, HardDrive, MemoryStick, RefreshCw, RotateCcw, type LucideIcon } from 'lucide-react';
import { useAuditArchives } from '@/core/audit';
import { ltr, useI18n } from '@/core/i18n';
import { deviceBackendKind, deviceStorageSizes, getCold, listColdKeys } from '@/core/lib/deviceStore';
import { resetDemoData, useStorageProblem } from '@/core/lib/persist';
import type { Msg } from '@/core/types';
import { Alert, Button, ConfirmDialog, DataTable, Panel, useToast, type Column } from '@/core/ui';
import { coldUsage, formatSize, mergeUsage, storageBackendOf, storeLabel, usageFromSizes, type StorageBackend, type StoreUsage } from './lib';
import { m } from './messages';

/** Every data store on the device, with the size the device store reports for it. */
function readUsage(): StoreUsage[] {
  try {
    return usageFromSizes(deviceStorageSizes());
  } catch {
    /* storage cannot be read: nothing to list */
    return [];
  }
}

/** Archive segments (cold keys: kept on the device, never held in memory), each with its saved size. */
async function readArchiveUsage(): Promise<StoreUsage[]> {
  try {
    const keys = await listColdKeys();
    return await Promise.all(keys.map(async (key) => coldUsage(key, await getCold(key).catch(() => null))));
  } catch {
    return [];
  }
}

const BACKEND: Record<StorageBackend, { icon: LucideIcon; label: Msg; note: Msg }> = {
  indexeddb: { icon: Database, label: m.backendIndexedDb, note: m.backendIndexedDbNote },
  localStorage: { icon: HardDrive, label: m.backendLocal, note: m.backendLocalNote },
  memory: { icon: MemoryStick, label: m.backendMemory, note: m.backendMemoryNote },
};

export function DemoDataPanel() {
  const { tr, pct, num } = useI18n();
  const toast = useToast();
  const problem = useStorageProblem();
  const archives = useAuditArchives();
  const [stores, setStores] = useState<StoreUsage[]>(readUsage);
  const [archiveUsage, setArchiveUsage] = useState<StoreUsage[]>([]);
  const [backend, setBackend] = useState<StorageBackend>(() => storageBackendOf(deviceBackendKind()));
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Archive segments are measured again when the audit trail moves older entries into a new one, and on "Refresh".
  const [archiveReads, setArchiveReads] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void readArchiveUsage().then((sizes) => {
      if (!cancelled) setArchiveUsage(sizes);
    });
    return () => {
      cancelled = true;
    };
  }, [archives, archiveReads]);

  const usage = useMemo(() => mergeUsage(stores, archiveUsage), [stores, archiveUsage]);
  const total = useMemo(() => usage.reduce((sum, store) => sum + store.chars, 0), [usage]);
  const refresh = useCallback(() => {
    setStores(readUsage());
    setBackend(storageBackendOf(deviceBackendKind()));
    setArchiveReads((count) => count + 1);
    toast.info(tr(m.usageRefreshed), { id: 'storage-usage' });
  }, [toast, tr]);
  const where = BACKEND[backend];
  const WhereIcon = where.icon;

  const columns = useMemo<Column<StoreUsage>[]>(
    () => [
      {
        key: 'store',
        header: tr(m.store),
        cell: (store) => (
          <span className="flex min-w-0 flex-col items-start">
            <span className="text-ink">{tr(storeLabel(store.name))}</span>
            <span className="num text-xs text-ink-3">{store.key}</span>
          </span>
        ),
        footer: tr(m.storageUsed),
      },
      {
        key: 'size',
        header: tr(m.size),
        align: 'end',
        cell: (store) => <span className="num">{formatSize(store.chars)}</span>,
        footer: <span className="num">{formatSize(total)}</span>,
      },
      {
        key: 'share',
        header: tr(m.share),
        align: 'end',
        cell: (store) => <span className="num text-ink-2">{pct(total > 0 ? (store.chars / total) * 100 : 0, 1)}</span>,
      },
    ],
    [tr, pct, total],
  );

  const reset = () => {
    setResetting(true);
    resetDemoData('/');
  };

  return (
    <Panel
      id="demo-data"
      title={tr(m.demoTitle)}
      subtitle={tr(m.demoSubtitle)}
      padding="none"
      actions={
        <Button size="sm" icon={RefreshCw} onClick={refresh} data-testid="storage-refresh">
          {tr(m.refreshUsage)}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 p-4">
        {problem ? <Alert tone={problem === 'unavailable' ? 'warn' : 'bad'}>{tr(problem === 'unavailable' ? m.storageUnavailable : m.storageFull)}</Alert> : null}
        <p className="text-sm text-ink" data-testid="storage-total">
          <span className="num text-lg font-semibold">{formatSize(total)}</span>{' '}
          <span className="text-ink-2">{tr(m.storageSummary, { n: num(usage.length) })}</span>
        </p>
        <div className="flex items-start gap-2.5 text-sm" data-testid="storage-backend" data-backend={backend}>
          <WhereIcon className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden="true" />
          <p className="min-w-0">
            <span className="text-ink-2">{tr(m.backendLabel)}</span>{' '}
            <span className="font-medium text-ink">{tr(where.label, { name: ltr('IndexedDB') })}</span>
            <span className="mt-0.5 block text-[13px] text-ink-2">{tr(where.note)}</span>
          </p>
        </div>
        <p className="text-[13px] text-ink-2">{tr(m.storageNote)}</p>
      </div>
      <div className="border-t border-line" data-testid="storage-usage">
        <DataTable
          bare
          dense
          pageSize={0}
          caption={tr(m.storageCaption)}
          columns={columns}
          rows={usage}
          rowKey={(store) => store.key}
          empty={<p className="text-sm text-ink-2">{tr(m.noStores)}</p>}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-line p-4">
        <p className="min-w-0 flex-1 basis-56 text-[13px] text-ink-2">{tr(m.resetHint)}</p>
        <Button variant="danger" icon={RotateCcw} onClick={() => setConfirming(true)} data-testid="reset-demo">
          {tr(m.resetDemo)}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        tone="danger"
        busy={resetting}
        title={tr(m.resetConfirmTitle)}
        message={tr(m.resetConfirmBody)}
        confirmLabel={tr(m.resetDemo)}
        onCancel={() => setConfirming(false)}
        onConfirm={reset}
      />
    </Panel>
  );
}
