/** Demo data: how much browser storage each data store uses, and the reset to a fresh demo environment. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { loadAuditArchive, useAudit, useAuditArchives } from '@/core/audit';
import { useAuth } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useLedger } from '@/core/ledger';
import { resetDemoData, STORAGE_PREFIX, useStorageProblem } from '@/core/lib/persist';
import { useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import { Alert, Button, ConfirmDialog, DataTable, Panel, useToast, type Column } from '@/core/ui';
import { useConstruction } from '@/sectors/construction/data';
import { useLogistics } from '@/sectors/logistics/data';
import { useRestaurant } from '@/sectors/restaurant/data';
import { formatSize, measureStores, mergeUsage, storageUsage, storeLabel, type PersistedStore, type StoreUsage } from './lib';
import { m } from './messages';

/** Every persisted store of the platform. A store added later still shows up while the data is in browser storage. */
const STORES: readonly PersistedStore[] = [useAuth, useAudit, useLedger, useSettings, useNumbering, useLogistics, useConstruction, useRestaurant];

/** What is in browser storage first, then what each store would save (the device may keep it in its database). */
function readUsage(): StoreUsage[] {
  let stored: StoreUsage[] = [];
  try {
    stored = storageUsage(window.localStorage);
  } catch {
    /* storage is disabled: the stores are measured instead */
  }
  return mergeUsage(stored, measureStores(STORES));
}

/** Size of each audit archive segment; a segment that cannot be read counts as empty. */
async function readArchiveUsage(indexes: readonly number[]): Promise<StoreUsage[]> {
  const sizes = await Promise.all(
    indexes.map(async (index) => {
      const key = `${STORAGE_PREFIX}archive:audit-${index}`;
      try {
        const entries = await loadAuditArchive(index);
        return { key, name: key.slice(STORAGE_PREFIX.length), chars: key.length + JSON.stringify(entries).length };
      } catch {
        return { key, name: key.slice(STORAGE_PREFIX.length), chars: 0 };
      }
    }),
  );
  return sizes;
}

export function DemoDataPanel() {
  const { tr, pct, num } = useI18n();
  const toast = useToast();
  const problem = useStorageProblem();
  const archives = useAuditArchives();
  const [stores, setStores] = useState<StoreUsage[]>(readUsage);
  const [archiveUsage, setArchiveUsage] = useState<StoreUsage[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void readArchiveUsage(archives.map((archive) => archive.index)).then((sizes) => {
      if (!cancelled) setArchiveUsage(sizes);
    });
    return () => {
      cancelled = true;
    };
  }, [archives]);

  const usage = useMemo(() => mergeUsage(stores, archiveUsage), [stores, archiveUsage]);
  const total = useMemo(() => usage.reduce((sum, store) => sum + store.chars, 0), [usage]);
  const refresh = useCallback(() => {
    setStores(readUsage());
    toast.info(tr(m.usageRefreshed), { id: 'storage-usage' });
  }, [toast, tr]);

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
        {problem ? <Alert tone={problem === 'full' ? 'bad' : 'warn'}>{tr(problem === 'full' ? m.storageFull : m.storageUnavailable)}</Alert> : null}
        <p className="text-sm text-ink" data-testid="storage-total">
          <span className="num text-lg font-semibold">{formatSize(total)}</span>{' '}
          <span className="text-ink-2">{tr(m.storageSummary, { n: num(usage.length) })}</span>
        </p>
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
