/**
 * The two schedules behind a payment certificate, straight from its stored snapshot: the BOQ progress table
 * (previous and current cumulative %, cumulative value, previous value, this period) and the approved variations
 * billed by completion.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, ListChecks } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { sumBy } from '@/core/money';
import { useWorkspace } from '@/core/layout';
import { DataTable, EmptyState, LinkButton, Money, Panel, Switch, type Column } from '@/core/ui';
import { useConstruction, type Ipc, type IpcItem, type IpcVariation } from '@/sectors/construction/data';
import { m } from '../messages';
import { Pct, SignedAmount } from './bits';

interface BoqRow {
  item: IpcItem;
  description: string;
  section: string;
  /** Position in the bill, so the default order is the BOQ's own. */
  index: number;
}

export function IpcBoqPanel({ ipc }: { ipc: Ipc }) {
  const { tr, L } = useI18n();
  const boqItems = useConstruction((state) => state.boqItems);
  const [onlyMoved, setOnlyMoved] = useState(false);

  const rows = useMemo<BoqRow[]>(() => {
    const byId = new Map(boqItems.map((item) => [item.id, item]));
    return ipc.items.map((item, index) => {
      const boq = byId.get(item.boqItemId);
      return {
        item,
        description: boq ? L(boq, 'description') : tr(m.itemRemoved),
        section: boq ? L(boq, 'section') : '',
        index,
      };
    });
  }, [ipc.items, boqItems, L, tr]);
  const shown = useMemo(() => (onlyMoved ? rows.filter((row) => row.item.thisValue !== 0) : rows), [rows, onlyMoved]);

  const columns = useMemo<Column<BoqRow>[]>(
    () => [
      {
        key: 'code',
        header: tr(m.colItem),
        cell: ({ item }) => <span className="num font-medium">{item.code}</span>,
        sortValue: ({ index }) => index,
        footer: tr(common.total),
      },
      {
        key: 'description',
        header: tr(common.description),
        cell: ({ description, section }) => (
          <span className="flex max-w-80 min-w-32 flex-col sm:min-w-48">
            <span>{description}</span>
            {section ? <span className="text-xs text-ink-2">{section}</span> : null}
          </span>
        ),
        sortValue: ({ description }) => description,
      },
      {
        key: 'amount',
        header: tr(m.colContractAmount),
        align: 'end',
        cell: ({ item }) => <Money value={item.amount} plain />,
        sortValue: ({ item }) => item.amount,
        footer: (visible) => <Money value={sumBy(visible, ({ item }) => item.amount)} plain />,
        hideBelow: 'sm',
      },
      {
        key: 'previousPct',
        header: tr(m.colPreviousPct),
        align: 'end',
        cell: ({ item }) => <Pct value={item.previousPct} className="text-ink-2" />,
        sortValue: ({ item }) => item.previousPct,
      },
      {
        key: 'cumulativePct',
        header: tr(m.colCurrentPct),
        align: 'end',
        cell: ({ item }) => <Pct value={item.cumulativePct} className={item.cumulativePct !== item.previousPct ? 'font-semibold text-ink' : 'text-ink-2'} />,
        sortValue: ({ item }) => item.cumulativePct,
      },
      {
        key: 'cumulativeValue',
        header: tr(m.colCumulativeValue),
        align: 'end',
        cell: ({ item }) => <Money value={item.cumulativeValue} plain />,
        sortValue: ({ item }) => item.cumulativeValue,
        // The whole bill shows the certificate's own figure; a filtered view adds up what it shows.
        footer: (visible) => <Money value={visible.length === ipc.items.length ? ipc.boqWorkDone : sumBy(visible, ({ item }) => item.cumulativeValue)} plain />,
        hideBelow: 'sm',
      },
      {
        key: 'previousValue',
        header: tr(m.colPreviousValue),
        align: 'end',
        cell: ({ item }) => <Money value={item.previousValue} plain className="text-ink-2" />,
        sortValue: ({ item }) => item.previousValue,
        footer: (visible) => <Money value={sumBy(visible, ({ item }) => item.previousValue)} plain />,
        hideBelow: 'sm',
      },
      {
        key: 'thisValue',
        header: tr(m.colThisPeriod),
        align: 'end',
        cell: ({ item }) =>
          item.thisValue === 0 ? <span className="text-ink-3">—</span> : <Money value={item.thisValue} plain strong />,
        sortValue: ({ item }) => item.thisValue,
        footer: (visible) => <Money value={sumBy(visible, ({ item }) => item.thisValue)} plain />,
      },
    ],
    [tr, ipc.items, ipc.boqWorkDone],
  );

  return (
    <Panel title={tr(m.boqProgress)} subtitle={tr(m.boqProgressSubtitle)} padding="none">
      <DataTable
        bare
        dense
        caption={tr(m.boqProgress)}
        columns={columns}
        rows={shown}
        rowKey={({ item }) => item.boqItemId}
        pageSize={0}
        search={{ placeholder: tr(m.searchBoq), text: ({ item, description, section }) => `${item.code} ${description} ${section}` }}
        toolbar={<Switch checked={onlyMoved} onChange={setOnlyMoved} label={tr(m.onlyMoved)} />}
        empty={<EmptyState icon={ListChecks} title={tr(m.noMovement)} />}
      />
    </Panel>
  );
}

interface VariationRow {
  variation: IpcVariation;
  description: string;
}

export function IpcVariationsPanel({ ipc }: { ipc: Ipc }) {
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const variations = useConstruction((state) => state.variations);

  const rows = useMemo<VariationRow[]>(() => {
    const byId = new Map(variations.map((vo) => [vo.id, vo]));
    return ipc.variations.map((variation) => {
      const vo = byId.get(variation.variationId);
      return { variation, description: vo ? L(vo, 'description') : '' };
    });
  }, [ipc.variations, variations, L]);

  const variationsLink = path(`variations?project=${encodeURIComponent(ipc.projectId)}`);
  const columns: Column<VariationRow>[] = [
    {
      key: 'number',
      header: tr(m.colVariation),
      cell: ({ variation }) => (
        <Link to={`${variationsLink}&vo=${encodeURIComponent(variation.variationId)}`} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
          {variation.number}
        </Link>
      ),
      footer: tr(common.total),
    },
    {
      key: 'description',
      header: tr(common.description),
      cell: ({ description }) => <span className="block max-w-96 min-w-48">{description || '—'}</span>,
    },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: ({ variation }) => <SignedAmount value={variation.amount} />,
      footer: <SignedAmount value={sumBy(ipc.variations, (variation) => variation.amount)} />,
    },
    {
      key: 'completion',
      header: tr(m.colCompletion),
      align: 'end',
      cell: ({ variation }) => <Pct value={variation.completionPct} />,
    },
    {
      key: 'value',
      header: tr(m.colValueDone),
      align: 'end',
      cell: ({ variation }) => <SignedAmount value={variation.value} strong />,
      footer: <SignedAmount value={ipc.variationWorkDone} />,
    },
  ];

  return (
    <Panel
      title={tr(m.ipcVariations)}
      subtitle={tr(m.ipcVariationsSubtitle)}
      padding="none"
      actions={
        <LinkButton to={variationsLink} size="sm" icon={ArrowLeftRight}>
          {tr(m.manageVariations)}
        </LinkButton>
      }
    >
      {rows.length > 0 ? (
        <DataTable bare dense caption={tr(m.ipcVariations)} columns={columns} rows={rows} rowKey={({ variation }) => variation.variationId} pageSize={0} />
      ) : (
        <p className="px-4 py-3 text-sm text-ink-2">{tr(m.noIpcVariations)}</p>
      )}
    </Panel>
  );
}
