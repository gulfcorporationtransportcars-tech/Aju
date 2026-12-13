/**
 * Project file — bill of quantities: items grouped by section with quantity, rate, amount, the cost budget by
 * type, planned margin, progress (editable by the QS / manager, feeding the payment certificates) and the value
 * of work done; section subtotals and grand totals; CSV export and the printable bill.
 */
import { useMemo, useState } from 'react';
import { Download, ListChecks, Plus, Printer, SlidersHorizontal } from 'lucide-react';
import { formatAmount } from '@/core/money';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { downloadCsv } from '@/core/lib/csv';
import {
  Button,
  DataTable,
  EmptyState,
  IconButton,
  Money,
  Panel,
  ProgressBar,
  SearchInput,
  SegmentedControl,
  cn,
  matchesSearch,
  type Column,
} from '@/core/ui';
import { boqBudgetVsActual, unitLabels, useConstruction, vocab, type BoqBudgetRow, type BoqItem, type Project } from '@/sectors/construction/data';
import { BoqItemFormModal } from '../components/BoqItemFormModal';
import { BoqPreview } from '../components/documents';
import { ProgressEditorModal } from '../components/ProgressEditorModal';
import { useCounted, usePermissions } from '../hooks';
import { BUDGET_TYPES, formatPct, formatQty, groupBoqBySection, type BoqSectionGroup } from '../lib';
import { m } from '../messages';

type ColumnView = 'all' | 'contract' | 'budget';

type TableRow =
  | { kind: 'section'; key: string; group: BoqSectionGroup }
  | { kind: 'item'; key: string; row: BoqBudgetRow }
  | { kind: 'subtotal'; key: string; group: BoqSectionGroup };

const BUDGET_HEADER = { material: m.budgetMaterial, labor: m.budgetLabor, equipment: m.budgetEquipment, subcontract: m.budgetSubcontract } as const;
const CONTRACT_COLUMNS = new Set(['code', 'description', 'unit', 'quantity', 'rate', 'amount', 'progress', 'workDone']);
const BUDGET_COLUMNS = new Set(['code', 'description', 'amount', 'material', 'labor', 'equipment', 'subcontract', 'budgetTotal', 'margin']);

export function BoqTab({ project }: { project: Project }) {
  const { tr, L, lang } = useI18n();
  const data = useConstruction();
  const { canManageBoq } = usePermissions();
  const counted = useCounted();
  const canEdit = canManageBoq && project.status !== 'closed';
  const [query, setQuery] = useState('');
  const [view, setView] = useState<ColumnView>('all');
  const [editing, setEditing] = useState<BoqItem | 'new' | null>(null);
  const [progressFor, setProgressFor] = useState<string[] | null>(null);
  const [printing, setPrinting] = useState(false);

  const bva = useMemo(() => boqBudgetVsActual(data, project.id), [data, project.id]);
  const visibleRows = useMemo(
    () =>
      bva.rows.filter(({ item }) =>
        matchesSearch(`${item.code} ${item.description_ar} ${item.description_en} ${item.section_ar} ${item.section_en}`, query),
      ),
    [bva.rows, query],
  );
  const groups = useMemo(() => groupBoqBySection(visibleRows), [visibleRows]);
  const tableRows = useMemo<TableRow[]>(
    () =>
      groups.flatMap((group) => [
        { kind: 'section' as const, key: `section:${group.key}`, group },
        ...group.rows.map((row) => ({ kind: 'item' as const, key: row.item.id, row })),
        { kind: 'subtotal' as const, key: `subtotal:${group.key}`, group },
      ]),
    [groups],
  );

  // Grand totals follow what is listed, so a search shows the totals of its matches.
  const totals = useMemo(() => {
    const sum = { amount: 0, workDone: 0, material: 0, labor: 0, equipment: 0, subcontract: 0, budget: 0, margin: 0 };
    for (const group of groups) {
      sum.amount += group.amount;
      sum.workDone += group.workDone;
      for (const type of BUDGET_TYPES) sum[type] += group.budget[type];
      sum.budget += group.budget.total;
      sum.margin += group.plannedMargin;
    }
    return sum;
  }, [groups]);
  const progressOfTotals = totals.amount > 0 ? (totals.workDone / totals.amount) * 100 : 0;

  const columns = useMemo<Column<TableRow>[]>(() => {
    const money = (value: number) => <Money value={value} plain />;
    const budgetColumn = (type: (typeof BUDGET_TYPES)[number]): Column<TableRow> => ({
      key: type,
      header: tr(BUDGET_HEADER[type]),
      align: 'end',
      cell: (entry) => (entry.kind === 'section' ? null : money(entry.kind === 'item' ? entry.row.budget[type] : entry.group.budget[type])),
      footer: money(totals[type]),
    });
    const all: Column<TableRow>[] = [
      {
        key: 'code',
        header: tr(m.itemCode),
        // For the people who keep the bill, the item reference opens the item.
        cell: (entry) => {
          if (entry.kind !== 'item') return null;
          const { item } = entry.row;
          return canEdit ? (
            <button
              type="button"
              onClick={() => setEditing(item)}
              aria-label={tr(m.editBoqItem, { code: item.code })}
              title={tr(m.editBoqItem, { code: item.code })}
              className="num -mx-1 rounded-sm px-1 font-medium text-accent-ink underline-offset-2 hover:underline"
            >
              {item.code}
            </button>
          ) : (
            <span className="num font-medium">{item.code}</span>
          );
        },
        className: 'w-px whitespace-nowrap',
      },
      {
        key: 'description',
        header: tr(m.itemDescription),
        cell: (entry) => {
          if (entry.kind === 'section') {
            return (
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-semibold text-ink">{L(entry.group, 'section')}</span>
                <span className="text-xs font-normal text-ink-2">{counted(entry.group.rows.length, m.itemsCountOne, m.itemsCount)}</span>
              </span>
            );
          }
          if (entry.kind === 'subtotal') return <span className="text-[13px] text-ink-2">{tr(m.sectionSubtotal, { section: L(entry.group, 'section') })}</span>;
          return <span className="block max-w-96 min-w-56">{L(entry.row.item, 'description')}</span>;
        },
        footer: tr(m.grandTotal),
      },
      {
        key: 'unit',
        header: tr(common.unit),
        cell: (entry) => (entry.kind === 'item' ? <span className="whitespace-nowrap text-ink-2">{tr(unitLabels[entry.row.item.unit])}</span> : null),
      },
      {
        key: 'quantity',
        header: tr(common.quantity),
        align: 'end',
        cell: (entry) => (entry.kind === 'item' ? <span className="num">{formatQty(entry.row.item.quantity)}</span> : null),
      },
      {
        key: 'rate',
        header: tr(vocab.rate),
        align: 'end',
        cell: (entry) => (entry.kind === 'item' ? money(entry.row.item.rate) : null),
      },
      {
        key: 'amount',
        header: tr(m.contractAmount),
        align: 'end',
        cell: (entry) => (entry.kind === 'section' ? null : money(entry.kind === 'item' ? entry.row.item.amount : entry.group.amount)),
        footer: money(totals.amount),
      },
      {
        key: 'progress',
        header: tr(vocab.progress),
        cell: (entry) => {
          if (entry.kind !== 'item') return null;
          const { item } = entry.row;
          return (
            <span className="flex min-w-36 items-center gap-1.5">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="num self-start text-[13px] font-medium">{formatPct(item.progressPct)}</span>
                <ProgressBar size="sm" value={item.progressPct} tone={item.progressPct >= 100 ? 'good' : 'accent'} />
              </span>
              {canEdit ? (
                <IconButton icon={SlidersHorizontal} size="sm" label={tr(m.updateProgressOf, { code: item.code })} onClick={() => setProgressFor([item.id])} />
              ) : null}
            </span>
          );
        },
        footer: <span className="num">{formatPct(progressOfTotals)}</span>,
      },
      {
        key: 'workDone',
        header: tr(vocab.workDone),
        align: 'end',
        cell: (entry) => (entry.kind === 'section' ? null : money(entry.kind === 'item' ? entry.row.workDone : entry.group.workDone)),
        footer: money(totals.workDone),
      },
      ...BUDGET_TYPES.map(budgetColumn),
      {
        key: 'budgetTotal',
        header: tr(m.budgetTotal),
        align: 'end',
        cell: (entry) => (entry.kind === 'section' ? null : money(entry.kind === 'item' ? entry.row.budgetTotal : entry.group.budget.total)),
        footer: money(totals.budget),
      },
      {
        key: 'margin',
        header: tr(m.plannedMargin),
        align: 'end',
        cell: (entry) => (entry.kind === 'section' ? null : money(entry.kind === 'item' ? entry.row.plannedMargin : entry.group.plannedMargin)),
        footer: money(totals.margin),
      },
    ];
    return all.filter((column) => {
      // The margin the company plans to make is for the people who price and manage the contract.
      if (column.key === 'margin' && !canManageBoq) return false;
      if (view === 'contract') return CONTRACT_COLUMNS.has(column.key);
      if (view === 'budget') return BUDGET_COLUMNS.has(column.key);
      return true;
    });
  }, [tr, L, counted, totals, progressOfTotals, canEdit, canManageBoq, view]);

  const exportCsv = () => {
    downloadCsv(
      `${tr(m.boqCsv)}-${project.code}-${lang}.csv`,
      [
        tr(m.section),
        tr(m.itemCode),
        tr(m.itemDescription),
        tr(common.unit),
        tr(common.quantity),
        tr(vocab.rate),
        tr(m.contractAmount),
        tr(m.budgetMaterial),
        tr(m.budgetLabor),
        tr(m.budgetEquipment),
        tr(m.budgetSubcontract),
        tr(m.budgetTotal),
        ...(canManageBoq ? [tr(m.plannedMargin)] : []),
        `${tr(vocab.progress)} %`,
        tr(vocab.workDone),
      ],
      visibleRows.map((row) => [
        L(row.item, 'section'),
        row.item.code,
        L(row.item, 'description'),
        tr(unitLabels[row.item.unit]),
        row.item.quantity,
        formatAmount(row.item.rate, { grouping: false }),
        formatAmount(row.item.amount, { grouping: false }),
        formatAmount(row.budget.material, { grouping: false }),
        formatAmount(row.budget.labor, { grouping: false }),
        formatAmount(row.budget.equipment, { grouping: false }),
        formatAmount(row.budget.subcontract, { grouping: false }),
        formatAmount(row.budgetTotal, { grouping: false }),
        ...(canManageBoq ? [formatAmount(row.plannedMargin, { grouping: false })] : []),
        row.item.progressPct,
        formatAmount(row.workDone, { grouping: false }),
      ]),
    );
  };

  const progressItems = progressFor ? bva.rows.filter((row) => progressFor.includes(row.item.id)).map((row) => row.item) : [];
  const hasItems = bva.rows.length > 0;

  return (
    <>
      <Panel
        title={tr(vocab.boq)}
        subtitle={tr(m.boqSubtitle)}
        padding="none"
        actions={
          hasItems ? (
            <>
              <Button size="sm" icon={Download} onClick={exportCsv}>
                {tr(common.exportCsv)}
              </Button>
              <Button size="sm" icon={Printer} onClick={() => setPrinting(true)}>
                {tr(common.print)}
              </Button>
              {canEdit ? (
                <>
                  <Button size="sm" icon={ListChecks} onClick={() => setProgressFor(bva.rows.map((row) => row.item.id))}>
                    {tr(m.updateProgress)}
                  </Button>
                  <Button size="sm" variant="primary" icon={Plus} onClick={() => setEditing('new')}>
                    {tr(m.addBoqItem)}
                  </Button>
                </>
              ) : null}
            </>
          ) : undefined
        }
      >
        {hasItems ? (
          <DataTable
            bare
            dense
            caption={tr(vocab.boq)}
            columns={columns}
            rows={tableRows}
            rowKey={(entry) => entry.key}
            pageSize={0}
            rowClassName={(entry) => cn(entry.kind === 'section' && 'bg-sunken/60', entry.kind === 'subtotal' && 'bg-canvas font-medium')}
            toolbar={
              <>
                <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchBoq)} aria-label={tr(m.searchBoq)} className="w-full sm:w-72" />
                <SegmentedControl
                  size="sm"
                  label={tr(m.boqColumns)}
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'all', label: tr(m.boqViewAll) },
                    { value: 'contract', label: tr(m.boqViewContract) },
                    { value: 'budget', label: tr(m.boqViewBudget) },
                  ]}
                />
              </>
            }
            empty={
              <EmptyState
                title={tr(common.noResults)}
                action={
                  <Button size="sm" onClick={() => setQuery('')}>
                    {tr(common.clear)}
                  </Button>
                }
              />
            }
          />
        ) : (
          <EmptyState
            icon={ListChecks}
            title={tr(m.noBoqTitle)}
            description={canEdit ? tr(m.noBoqBody) : tr(m.noBoqBodyReadOnly)}
            action={
              canEdit ? (
                <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
                  {tr(m.addBoqItem)}
                </Button>
              ) : undefined
            }
          />
        )}
      </Panel>

      {editing ? <BoqItemFormModal open onClose={() => setEditing(null)} project={project} item={editing === 'new' ? undefined : editing} /> : null}
      {progressFor && progressItems.length > 0 ? <ProgressEditorModal open onClose={() => setProgressFor(null)} project={project} items={progressItems} /> : null}
      {printing ? <BoqPreview project={project} onClose={() => setPrinting(false)} /> : null}
    </>
  );
}
