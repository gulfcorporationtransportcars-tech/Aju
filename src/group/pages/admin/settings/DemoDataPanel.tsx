/** Demo data: how much browser storage each data store uses, and the reset to a fresh demo environment. */
import { useCallback, useMemo, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { resetDemoData, useStorageProblem } from '@/core/lib/persist';
import { Alert, Button, ConfirmDialog, DataTable, Panel, ProgressBar, useToast, type Column } from '@/core/ui';
import { formatSize, storageUsage, storeLabel, TYPICAL_QUOTA_CHARS, type StoreUsage } from './lib';
import { m } from './messages';

function readUsage(): StoreUsage[] {
  try {
    return storageUsage(window.localStorage);
  } catch {
    return [];
  }
}

export function DemoDataPanel() {
  const { tr, pct } = useI18n();
  const toast = useToast();
  const problem = useStorageProblem();
  const [usage, setUsage] = useState<StoreUsage[]>(readUsage);
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);

  const total = useMemo(() => usage.reduce((sum, store) => sum + store.chars, 0), [usage]);
  const refresh = useCallback(() => {
    setUsage(readUsage());
    toast.info(tr(m.usageRefreshed), { id: 'storage-usage' });
  }, [toast, tr]);

  const columns = useMemo<Column<StoreUsage>[]>(
    () => [
      {
        key: 'store',
        header: tr(m.store),
        cell: (store) => (
          <span className="flex min-w-0 flex-col">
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
        <ProgressBar
          value={total}
          max={TYPICAL_QUOTA_CHARS}
          tone={total > TYPICAL_QUOTA_CHARS * 0.85 ? 'warn' : 'accent'}
          label={`${tr(m.storageUsed)}: ${tr(m.storageOf, { used: formatSize(total), quota: formatSize(TYPICAL_QUOTA_CHARS) })}`}
          showValue
        />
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
