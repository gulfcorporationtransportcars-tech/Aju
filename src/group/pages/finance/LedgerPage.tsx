/**
 * Group ledger explorer: every posting of the three sectors, filterable and
 * exportable, with totals for the filtered set. Read-only by design — a
 * correction is a reversal made in the workspace that issued the document.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, FilterX, Layers, LockKeyhole, Sprout, Undo2, Zap, type LucideIcon } from 'lucide-react';
import { useAuth, type User } from '@/core/auth';
import { endOfMonth, startOfMonth, todayISO } from '@/core/date';
import { pickLang, useI18n } from '@/core/i18n';
import { getLedgerCategory, useLedgerEntries, type LedgerEntry } from '@/core/ledger';
import { useDebouncedValue, useDocumentTitle } from '@/core/lib/hooks';
import { formatAmount } from '@/core/money';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import type { ISODate } from '@/core/types';
import {
  Alert,
  Badge,
  Button,
  Combobox,
  DataTable,
  DateInput,
  EmptyState,
  Field,
  Money,
  PageHeader,
  Panel,
  SearchInput,
  Select,
  normalizeSearchText,
  type Column,
} from '@/core/ui';
import { LedgerEntryDrawer } from './components/LedgerEntryDrawer';
import { SectorChip } from '@/group/shared/SectorChip';
import {
  applyLedgerFilters,
  buildReversalIndex,
  categoryOptions,
  dimensionInfo,
  isKindFilter,
  isLedgerSource,
  isSectorId,
  LEDGER_SOURCES,
  parseLedgerFilters,
  posterId,
  writeLedgerFilters,
  ledgerSearchText,
  ledgerTotals,
  refTypeLabel,
  type LedgerFilters,
  type LedgerSource,
} from './lib/ledgerView';
import { LEDGER_KINDS } from './lib/pnl';
import { DocText } from '@/group/shared/DocText';
import { countText, POSTING_COUNT } from '@/group/shared/count';
import { useQueryUpdate } from '@/group/shared/query';
import { DIMENSION_LABEL, fm, KIND_LABEL, SOURCE_LABEL } from './messages';

const PAGE_SIZE = 25;

const SOURCE_ICON: Record<LedgerSource, LucideIcon> = { baseline: Archive, seed: Sprout, live: Zap, compaction: Layers };

/** Sort key that keeps postings of one day in the order they were made. */
const chronological = (entry: LedgerEntry) => `${entry.date}#${String(entry.seq).padStart(9, '0')}`;

export default function LedgerPage() {
  const { tr, lang, L, date, dateTime, num } = useI18n();
  useDocumentTitle(tr(fm.ledgerTitle));
  const entries = useLedgerEntries();
  const users = useAuth((state) => state.users);
  const today = todayISO();
  const [params, setParams] = useSearchParams();
  const updateQuery = useQueryUpdate();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  /* --------------------------- filters from the URL ------------------------ */
  const urlRef = params.get('ref') ?? '';
  const monthFrom = startOfMonth(today);
  const monthTo = endOfMonth(today);
  const filters = useMemo<LedgerFilters>(() => parseLedgerFilters(params, { from: monthFrom, to: monthTo }), [params, monthFrom, monthTo]);

  const setFilters = useCallback(
    (patch: Partial<LedgerFilters>) => {
      // Built on the address bar as it is now, so quick successive changes never undo each other.
      updateQuery((next) => writeLedgerFilters(next, { ...parseLedgerFilters(next, { from: monthFrom, to: monthTo }), ...patch }));
    },
    [updateQuery, monthFrom, monthTo],
  );
  const resetFilters = () => setParams(new URLSearchParams(), { replace: true });

  /* ----------------------- reference search (debounced) -------------------- */
  const [refDraft, setRefDraft] = useState(urlRef);
  const debouncedRef = useDebouncedValue(refDraft, 250);
  const pushedRef = useRef(urlRef);
  useEffect(() => {
    if (debouncedRef === pushedRef.current) return;
    pushedRef.current = debouncedRef;
    setFilters({ ref: debouncedRef.trim() });
  }, [debouncedRef, setFilters]);
  useEffect(() => {
    // The link changed from outside (a report, the drawer): show its reference in the box.
    if (urlRef === pushedRef.current.trim()) return;
    pushedRef.current = urlRef;
    setRefDraft(urlRef);
  }, [urlRef]);

  /* --------------------------------- rows ---------------------------------- */
  const searchCache = useRef(new WeakMap<LedgerEntry, string>());
  const searchText = useCallback((entry: LedgerEntry) => {
    let text = searchCache.current.get(entry);
    if (text === undefined) {
      text = normalizeSearchText(ledgerSearchText(entry));
      searchCache.current.set(entry, text);
    }
    return text;
  }, []);
  const rows = useMemo(() => applyLedgerFilters(entries, filters, searchText), [entries, filters, searchText]);
  const totals = useMemo(() => ledgerTotals(rows), [rows]);
  const reversals = useMemo(() => buildReversalIndex(entries), [entries]);
  const userByEmployeeId = useMemo(() => new Map(users.map((user) => [user.employeeId, user])), [users]);
  const postedBy = useCallback((employeeId: string | undefined): User | undefined => (employeeId ? userByEmployeeId.get(employeeId) : undefined), [userByEmployeeId]);
  const postedByText = (entry: LedgerEntry) => {
    const id = posterId(entry);
    const user = postedBy(id ?? undefined);
    return user ? L(user) : (id ?? tr(fm.system));
  };
  const selected = selectedId ? (reversals.byId.get(selectedId) ?? null) : null;

  const categories = useMemo(() => {
    const options = categoryOptions(entries, lang, { sector: filters.sector, kind: filters.kind });
    // A category named in the link stays selectable even when the other filters would hide it.
    if (filters.category && !options.some((option) => option.code === filters.category)) {
      options.unshift({ code: filters.category, kind: 'overhead', label: getLedgerCategory(filters.sector || 'logistics', filters.category).en });
    }
    return options;
  }, [entries, lang, filters.sector, filters.kind, filters.category]);

  const isDefault = !params.toString();
  const monthRange = { from: monthFrom, to: monthTo };
  const yearRange = { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  const rangeIs = (range: { from: ISODate | ''; to: ISODate | '' }) => filters.from === range.from && filters.to === range.to;

  /* -------------------------------- columns -------------------------------- */
  /** The marker that links the two halves of a reversal; it opens the other half. */
  const reversalMarker = (entry: LedgerEntry) => {
    const original = entry.reversalOf ? reversals.byId.get(entry.reversalOf) : undefined;
    const pair = original ?? reversals.reversedBy.get(entry.id);
    if (!pair) {
      // A reversal whose original is no longer listed on its own still says what it is.
      return entry.reversalOf ? (
        <Badge size="sm" tone="warn" icon={Undo2} className="mt-1">
          {tr(fm.reversal)}
        </Badge>
      ) : null;
    }
    return (
      <button
        type="button"
        onClick={() => setSelectedId(pair.id)}
        title={tr(fm.openPair, { seq: pair.seq })}
        className="mt-1 block rounded-md text-start hover:opacity-80"
      >
        <Badge size="sm" tone="warn" icon={Undo2}>
          {original ? tr(fm.reversalOf, { seq: original.seq }) : tr(fm.reversedBy, { seq: pair.seq })}
        </Badge>
      </button>
    );
  };

  const columns: Column<LedgerEntry>[] = [
    {
      key: 'date',
      header: tr(fm.date),
      cell: (entry) => (
        <>
          <span className="tabular block whitespace-nowrap">{date(entry.date)}</span>
          <span className="block text-xs text-ink-2">
            {tr(fm.seq)} <span className="num">{entry.seq}</span>
          </span>
        </>
      ),
      sortValue: chronological,
    },
    {
      key: 'sector',
      header: tr(fm.sector),
      cell: (entry) => <SectorChip sector={entry.sector} size="sm" />,
      sortValue: (entry) => tr(WORKSPACES[entry.sector].shortName),
    },
    {
      key: 'category',
      header: tr(fm.category),
      className: 'min-w-32',
      cell: (entry) => (
        <>
          <span className="block">{getLedgerCategory(entry.sector, entry.category)[lang]}</span>
          <span className="block text-xs text-ink-2">{tr(KIND_LABEL[entry.kind])}</span>
        </>
      ),
      sortValue: (entry) => getLedgerCategory(entry.sector, entry.category)[lang],
    },
    {
      key: 'document',
      header: tr(fm.document),
      cell: (entry) => {
        const type = refTypeLabel(entry.refType, lang);
        const marker = reversalMarker(entry);
        if (!entry.ref && !type && !marker) return <span className="text-ink-3">—</span>;
        return (
          <>
            {entry.ref ? <span className="num block font-medium">{entry.ref}</span> : null}
            {type ? <span className="block text-xs text-ink-2">{type}</span> : null}
            {marker}
          </>
        );
      },
      sortValue: (entry) => entry.ref ?? '',
    },
    {
      key: 'dimension',
      header: tr(fm.dimension),
      cell: (entry) => {
        const info = dimensionInfo(entry, lang);
        if (!info) return <span className="text-ink-3">—</span>;
        return (
          <span title={info.name !== info.code ? info.name : undefined}>
            <span className="num block">{info.code}</span>
            <span className="block text-xs text-ink-2">{tr(DIMENSION_LABEL[info.kind])}</span>
          </span>
        );
      },
      sortValue: (entry) => entry.dimension ?? '',
    },
    {
      key: 'memo',
      header: tr(fm.memo),
      className: 'min-w-36 max-w-64',
      cell: (entry) => {
        const memo = pickLang(entry, 'memo', lang);
        return memo ? (
          <span className="line-clamp-2" title={memo}>
            <DocText text={memo} />
          </span>
        ) : (
          <span className="text-ink-3">—</span>
        );
      },
    },
    {
      key: 'amount',
      header: tr(fm.netShort),
      align: 'end',
      cell: (entry) => <Money value={entry.amount} plain strong />,
      sortValue: (entry) => entry.amount,
    },
    {
      key: 'vat',
      header: tr(fm.vatAmount),
      align: 'end',
      cell: (entry) => (entry.vat ? <Money value={entry.vat} plain /> : <span className="text-ink-3">—</span>),
      sortValue: (entry) => entry.vat,
    },
    {
      key: 'source',
      header: tr(fm.source),
      cell: (entry) => (
        <>
          <Badge size="sm" icon={SOURCE_ICON[entry.source]} tone={entry.source === 'live' ? 'accent' : 'neutral'}>
            {tr(SOURCE_LABEL[entry.source])}
          </Badge>
          <span className="mt-0.5 block text-xs whitespace-nowrap text-ink-2" title={postedByText(entry)}>
            {posterId(entry) ? <span className="num">{posterId(entry)}</span> : tr(fm.system)}
          </span>
        </>
      ),
      sortValue: (entry) => `${entry.source} ${postedByText(entry)}`,
    },
  ];

  const kindOptions = [
    { value: '', label: tr(fm.allKinds) },
    ...LEDGER_KINDS.map((kind) => ({ value: kind, label: tr(KIND_LABEL[kind]) })),
    { value: 'cost', label: tr(fm.allCosts) },
    { value: 'gross', label: tr(fm.grossProfitKind) },
  ];

  return (
    <>
      <PageHeader title={tr(fm.ledgerTitle)} subtitle={tr(fm.ledgerSubtitle)} />

      <Alert tone="neutral" icon={LockKeyhole} title={tr(fm.readOnlyTitle)} className="mb-4">
        {tr(fm.readOnlyNote)}
      </Alert>

      <section aria-label={tr(fm.filters)} className="no-print mb-4 rounded-lg border border-line bg-surface p-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-[repeat(4,minmax(0,1fr))_9.5rem_9.5rem]">
          <Field label={tr(fm.sector)}>
            <Select
              value={filters.sector}
              onChange={(value) => setFilters({ sector: isSectorId(value) ? value : '', category: '' })}
              options={[{ value: '', label: tr(fm.allSectors) }, ...SECTOR_IDS.map((id) => ({ value: id, label: tr(WORKSPACES[id].shortName) }))]}
            />
          </Field>
          <Field label={tr(fm.kind)}>
            <Select value={filters.kind} onChange={(value) => setFilters({ kind: isKindFilter(value) ? value : '', category: '' })} options={kindOptions} />
          </Field>
          <Field label={tr(fm.category)}>
            <Combobox
              value={filters.category || null}
              onChange={(value) => setFilters({ category: value ?? '' })}
              options={categories.map((option) => ({ value: option.code, label: option.label, hint: tr(KIND_LABEL[option.kind]) }))}
              placeholder={tr(fm.allCategories)}
              clearable
            />
          </Field>
          <Field label={tr(fm.source)}>
            <Select
              value={filters.source}
              onChange={(value) => setFilters({ source: isLedgerSource(value) ? value : '' })}
              options={[{ value: '', label: tr(fm.allSources) }, ...LEDGER_SOURCES.map((source) => ({ value: source, label: tr(SOURCE_LABEL[source]) }))]}
            />
          </Field>
          <Field label={tr(fm.fromDate)}>
            <DateInput
              value={filters.from}
              max={filters.to || undefined}
              onChange={(value) => setFilters(value && filters.to && value > filters.to ? { from: value, to: value } : { from: value })}
            />
          </Field>
          <Field label={tr(fm.toDate)}>
            <DateInput
              value={filters.to}
              min={filters.from || undefined}
              onChange={(value) => setFilters(value && filters.from && value < filters.from ? { from: value, to: value } : { to: value })}
            />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
          <Field label={tr(fm.referenceSearch)} className="w-full sm:w-80">
            <SearchInput value={refDraft} onChange={setRefDraft} placeholder={tr(fm.referencePlaceholder)} />
          </Field>
          <div role="group" aria-label={tr(fm.datePresets)} className="flex flex-wrap items-center gap-2">
            <Button size="md" variant={rangeIs(monthRange) ? 'outline' : 'secondary'} aria-pressed={rangeIs(monthRange)} onClick={() => setFilters(monthRange)}>
              {tr(fm.thisMonth)}
            </Button>
            <Button size="md" variant={rangeIs(yearRange) ? 'outline' : 'secondary'} aria-pressed={rangeIs(yearRange)} onClick={() => setFilters(yearRange)}>
              {tr(fm.thisFiscalYear)}
            </Button>
            <Button
              size="md"
              variant={rangeIs({ from: '', to: '' }) ? 'outline' : 'secondary'}
              aria-pressed={rangeIs({ from: '', to: '' })}
              onClick={() => setFilters({ from: '', to: '' })}
            >
              {tr(fm.allDates)}
            </Button>
          </div>
          <Button variant="ghost" icon={FilterX} className="ms-auto" onClick={resetFilters} disabled={isDefault}>
            {tr(fm.resetFilters)}
          </Button>
        </div>
      </section>

      <Panel padding="none">
        <DataTable
          bare
          dense
          className="[&_td]:text-[13px]"
          caption={tr(fm.ledgerTitle)}
          columns={columns}
          rows={rows}
          rowKey={(entry) => entry.id}
          pageSize={PAGE_SIZE}
          initialSort={{ key: 'date', dir: 'desc' }}
          onRowClick={(entry) => setSelectedId(entry.id)}
          toolbar={
            <p className="text-sm text-ink-2" aria-live="polite" data-testid="ledger-count">
              {entries.length === 0 ? tr(fm.noPostingsTitle) : tr(fm.matchingPostings, { n: num(totals.count), total: countText(entries.length, POSTING_COUNT, lang) })}
            </p>
          }
          csv={{
            filename: `group-ledger-${filters.from || 'start'}-${filters.to || 'today'}`,
            headers: [
              tr(fm.seq),
              tr(fm.date),
              tr(fm.sector),
              tr(fm.category),
              tr(fm.kind),
              tr(fm.document),
              tr(fm.documentType),
              tr(fm.dimension),
              tr(fm.memoEn),
              tr(fm.memoAr),
              tr(fm.netAmount),
              tr(fm.vatAmount),
              tr(fm.source),
              tr(fm.postedBy),
              tr(fm.postedAt),
              tr(fm.reversalOfHeader),
            ],
            row: (entry) => [
              entry.seq,
              entry.date,
              tr(WORKSPACES[entry.sector].shortName),
              getLedgerCategory(entry.sector, entry.category)[lang],
              tr(KIND_LABEL[entry.kind]),
              entry.ref ?? '',
              refTypeLabel(entry.refType, lang),
              entry.dimension ?? '',
              entry.memo_en ?? '',
              entry.memo_ar ?? '',
              formatAmount(entry.amount, { grouping: false }),
              formatAmount(entry.vat, { grouping: false }),
              tr(SOURCE_LABEL[entry.source]),
              posterId(entry) ?? tr(fm.system),
              dateTime(entry.postedAt),
              entry.reversalOf ? (reversals.byId.get(entry.reversalOf)?.seq ?? '') : '',
            ],
          }}
          empty={
            <EmptyState
              title={tr(fm.noPostingsTitle)}
              description={tr(fm.noPostingsHint)}
              action={
                <Button icon={FilterX} onClick={resetFilters}>
                  {tr(fm.resetFilters)}
                </Button>
              }
            />
          }
        />
        <dl
          aria-label={tr(fm.totalsFor)}
          className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-b-[calc(var(--radius-lg)-1px)] border-t border-line-strong bg-canvas px-4 py-3 sm:grid-cols-3 xl:grid-cols-5"
        >
          <Total id="count" label={tr(fm.entriesCount)} value={<span className="num">{num(totals.count)}</span>} />
          <Total id="revenue" label={tr(fm.revenue)} value={<Money value={totals.revenue} />} />
          <Total id="costs" label={tr(fm.costs)} value={<Money value={totals.costs} />} />
          {/* Revenue and direct costs only: their net is the gross profit of the statement. */}
          <Total id="net" label={tr(filters.kind === 'gross' ? fm.grossProfit : fm.net)} value={<Money value={totals.net} strong />} />
          <Total
            id="vat"
            label={tr(fm.vatOutputInput)}
            value={
              <>
                <Money value={totals.outputVat} plain /> <span className="text-ink-3">/</span> <Money value={totals.inputVat} plain />
              </>
            }
          />
        </dl>
      </Panel>

      <LedgerEntryDrawer
        entry={selected}
        reversals={reversals}
        postedBy={postedBy}
        onClose={() => setSelectedId(null)}
        onOpen={(entry) => setSelectedId(entry.id)}
        onShowDocument={(ref) => {
          setSelectedId(null);
          setParams(new URLSearchParams({ ref }), { replace: true });
        }}
      />
    </>
  );
}

function Total({ id, label, value }: { id: string; label: string; value: ReactNode }) {
  return (
    <div className="min-w-0" data-testid={`ledger-total-${id}`}>
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-ink">{value}</dd>
    </div>
  );
}
