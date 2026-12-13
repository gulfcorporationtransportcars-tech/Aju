/**
 * Immutable audit log: integrity banner, the trail newest first with filters
 * (kept in the address bar, so `audit?actor=LG-1002` opens already filtered),
 * an entry drawer and a 14-day activity summary. There is no edit or delete
 * control on this screen, by design.
 */
import { useEffect, useMemo, useState } from 'react';
import { SearchX } from 'lucide-react';
import { useAuth } from '@/core/auth';
import { todayISO, toOmanDate } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useDebouncedValue, useDocumentTitle } from '@/core/lib/hooks';
import type { ISODate } from '@/core/types';
import {
  Button,
  Combobox,
  DataTable,
  DateInput,
  EmptyState,
  Modal,
  normalizeSearchText,
  PageHeader,
  SearchInput,
  Select,
  Tabs,
  type Column,
} from '@/core/ui';
import { countText, ENTRY_COUNT } from '../shared/count';
import { DepartmentChip } from '../shared/DepartmentChip';
import { DocText } from '@/group/shared/DocText';
import { useQueryParams } from '@/group/shared/query';
import { scrollToInPage } from '@/group/shared/scroll';
import { AUDIT_DEPARTMENTS, departmentLabel, isDepartmentId } from '../shared/departments';
import { ActionBadge } from './ActionBadge';
import { ActivitySummary } from './ActivitySummary';
import { EntryDrawer } from './EntryDrawer';
import { ArchiveNotice } from './ArchiveNotice';
import { IntegrityBanner } from './IntegrityBanner';
import {
  ACTION_META,
  activeAuditFilterCount,
  actorRoleLabel,
  AUDIT_ACTIONS,
  auditSearchText,
  distinctActors,
  entityLabel,
  filterAudit,
  indexAudit,
  isAuditAction,
  isQuickFilter,
  QUICK_ACTIONS,
  QUICK_FILTERS,
  quickFilterCounts,
  type AuditFilters,
  type AuditRow,
  type QuickFilter,
} from './lib';
import { m, QUICK_LABELS } from './messages';
import { useAuditChain } from './useAuditChain';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const FILTER_KEYS = ['quick', 'department', 'action', 'actor', 'from', 'to', 'q'] as const;

function readFilters(params: URLSearchParams): AuditFilters {
  const quick = params.get('quick');
  const department = params.get('department');
  const action = params.get('action');
  const day = (key: string): ISODate | '' => (ISO_DATE.test(params.get(key) ?? '') ? (params.get(key) as ISODate) : '');
  return {
    quick: isQuickFilter(quick) ? quick : 'all',
    department: isDepartmentId(department) ? department : '',
    action: isAuditAction(action) ? action : '',
    actor: params.get('actor')?.trim() ?? '',
    from: day('from'),
    to: day('to'),
    q: params.get('q') ?? '',
  };
}

export default function AuditPage() {
  const { tr, lang, date, time, dateTime, num } = useI18n();
  const [params, setParam] = useQueryParams();
  const audit = useAuditChain();
  const users = useAuth((state) => state.users);
  useDocumentTitle(tr(m.title));

  const filters = useMemo(() => readFilters(params), [params]);
  const entryParam = params.get('entry')?.trim() ?? '';
  const openSeq = /^\d+$/.test(entryParam) ? Number(entryParam) : null;

  // The search box types freely; the filter (and the address bar) follow a moment later.
  const [query, setQuery] = useState(filters.q);
  const debouncedQuery = useDebouncedValue(query, 200);
  useEffect(() => {
    if (debouncedQuery !== filters.q) setParam({ q: debouncedQuery });
    // Only typing drives the address bar; a filter change from elsewhere resets `query` below.
  }, [debouncedQuery]);

  const clearFilters = () => {
    setQuery('');
    setParam(Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])));
  };

  const rows = useMemo(() => indexAudit(audit.chain), [audit.chain]);

  // A link to an entry that has since been archived brings the archive on screen by itself.
  const { archiveStatus, firstLive, showArchive } = audit;
  useEffect(() => {
    if (openSeq !== null && archiveStatus === 'idle' && firstLive !== undefined && openSeq < firstLive.seq) showArchive();
  }, [openSeq, archiveStatus, firstLive, showArchive]);
  // A link (or bookmark) to an entry the trail does not hold says so, rather than opening the list without a word.
  // An entry older than the live trail waits for the archive; an unreadable archive is explained by its own notice.
  const openEntryFound = useMemo(() => openSeq !== null && audit.chain.some((entry) => entry.seq === openSeq), [openSeq, audit.chain]);
  const awaitingArchive =
    openSeq !== null && firstLive !== undefined && openSeq < firstLive.seq && (archiveStatus === 'idle' || archiveStatus === 'loading' || archiveStatus === 'error');
  const entryMissing = entryParam !== '' && !openEntryFound && !awaitingArchive;
  const chainFirst = audit.chain[0];
  const chainLast = audit.chain[audit.chain.length - 1];
  const searching = filters.q.trim() !== '';
  const haystacks = useMemo(
    () => (searching ? new Map(rows.map((row) => [row.entry.seq, normalizeSearchText(auditSearchText(row.entry))])) : null),
    [rows, searching],
  );
  const base = useMemo(
    () => filterAudit(rows, filters, { ignoreQuick: true, searchText: haystacks ? (row) => haystacks.get(row.entry.seq) ?? '' : undefined }),
    [rows, filters, haystacks],
  );
  const counts = useMemo(() => quickFilterCounts(base), [base]);
  const filtered = useMemo(
    () => (filters.quick === 'all' ? base : base.filter((row) => QUICK_ACTIONS[filters.quick as Exclude<QuickFilter, 'all'>].includes(row.entry.action))),
    [base, filters.quick],
  );
  const filterCount = activeAuditFilterCount(filters);
  const rangeInvalid = filters.from !== '' && filters.to !== '' && filters.from > filters.to;

  const departmentOptions = useMemo(
    () => [{ value: '', label: tr(m.allDepartments) }, ...AUDIT_DEPARTMENTS.map((id) => ({ value: id, label: tr(departmentLabel(id)) }))],
    [tr],
  );
  const actionOptions = useMemo(
    () => [{ value: '', label: tr(m.allActions) }, ...AUDIT_ACTIONS.map((action) => ({ value: action, label: tr(ACTION_META[action].label) }))],
    [tr],
  );
  const actorOptions = useMemo(() => {
    const options = new Map<string, { value: string; label: string; hint?: string }>();
    for (const user of users) {
      options.set(user.employeeId, { value: user.employeeId, label: lang === 'ar' ? user.name_ar : user.name_en, hint: user.employeeId });
    }
    for (const actor of distinctActors(rows)) {
      if (options.has(actor.actorId)) continue;
      const special = actor.actorId === 'anonymous' || actor.actorId === 'system';
      options.set(actor.actorId, {
        value: actor.actorId,
        label: special ? tr(actorRoleLabel(actor.actorId)) : lang === 'ar' ? actor.name_ar : actor.name_en,
        ...(special ? {} : { hint: actor.actorId }),
      });
    }
    // An id from a link that matches nobody still shows in the field, so the empty result explains itself.
    if (filters.actor && !options.has(filters.actor)) options.set(filters.actor, { value: filters.actor, label: filters.actor });
    return [...options.values()];
  }, [users, rows, lang, tr, filters.actor]);

  const columns = useMemo<Column<AuditRow>[]>(
    () => [
      {
        key: 'time',
        header: tr(m.timeOman),
        cell: ({ entry }) => (
          <time className="flex flex-col items-start whitespace-nowrap" dateTime={entry.at}>
            <span className="tabular text-ink">{date(entry.at)}</span>
            <span className="num text-[13px] text-ink-2">{time(entry.at)}</span>
          </time>
        ),
        sortValue: (row) => row.ms,
      },
      {
        key: 'actor',
        header: tr(m.actor),
        cell: ({ entry }) => {
          const signedIn = entry.actorId !== 'anonymous' && entry.actorId !== 'system';
          const name = lang === 'ar' ? entry.actorName_ar : entry.actorName_en;
          return (
            <span className="flex max-w-44 min-w-32 flex-col">
              <span className="truncate font-medium text-ink" title={name}>
                {name}
              </span>
              <span className="flex min-w-0 gap-2 text-[13px] text-ink-2">
                {signedIn ? <span className="num shrink-0">{entry.actorId}</span> : null}
                <span className="truncate">{tr(actorRoleLabel(entry.actorRole))}</span>
              </span>
            </span>
          );
        },
        sortValue: ({ entry }) => (lang === 'ar' ? entry.actorName_ar : entry.actorName_en),
      },
      {
        key: 'department',
        header: tr(m.department),
        cell: ({ entry }) => <DepartmentChip department={entry.workspace} size="sm" />,
        sortValue: ({ entry }) => AUDIT_DEPARTMENTS.indexOf(entry.workspace),
      },
      {
        key: 'action',
        header: tr(m.action),
        cell: ({ entry }) => <ActionBadge action={entry.action} size="sm" />,
        sortValue: ({ entry }) => tr(ACTION_META[entry.action]?.label ?? { en: entry.action, ar: entry.action }),
      },
      {
        key: 'record',
        header: tr(m.record),
        cell: ({ entry }) => (
          <span className="flex max-w-40 min-w-24 flex-col items-start">
            <span className="max-w-full truncate text-ink">{tr(entityLabel(entry.entity))}</span>
            {entry.entityId ? (
              <span className="num max-w-full truncate text-[13px] text-ink-2" title={entry.entityId}>
                {entry.entityId}
              </span>
            ) : null}
          </span>
        ),
        sortValue: ({ entry }) => `${entry.entity} ${entry.entityId ?? ''}`,
      },
      {
        key: 'summary',
        header: tr(m.summary),
        // The most informative column takes the width the others leave (they keep to their content), and
        // three lines; the title and the entry drawer hold the rest of a long summary.
        className: 'w-full',
        cell: ({ entry }) => {
          const text = lang === 'ar' ? entry.summary_ar : entry.summary_en;
          return (
            <span className="line-clamp-3 min-w-56 text-ink" title={text}>
              <DocText text={text} />
            </span>
          );
        },
      },
      {
        key: 'seq',
        header: tr(m.seq),
        align: 'end',
        cell: ({ entry }) => <span className="num text-ink-2">{entry.seq}</span>,
        sortValue: ({ entry }) => entry.seq,
      },
    ],
    [tr, lang, date, time],
  );

  const csv = useMemo(
    () => ({
      filename: `darwas-audit-log-${todayISO()}`,
      headers: [
        tr(m.seq),
        tr(m.timeOman),
        tr(m.csvTimeUtc),
        tr(m.employeeId),
        tr(m.nameEn),
        tr(m.nameAr),
        tr(m.csvRole),
        tr(m.department),
        tr(m.action),
        tr(m.recordType),
        tr(m.recordId),
        tr(m.summaryEn),
        tr(m.summaryAr),
        tr(m.csvMeta),
        tr(m.csvPrevHash),
        tr(m.csvHash),
      ],
      row: ({ entry }: AuditRow) => [
        entry.seq,
        dateTime(entry.at),
        entry.at,
        entry.actorId,
        entry.actorName_en,
        entry.actorName_ar,
        tr(actorRoleLabel(entry.actorRole)),
        tr(departmentLabel(entry.workspace)),
        tr(ACTION_META[entry.action]?.label ?? { en: entry.action, ar: entry.action }),
        tr(entityLabel(entry.entity)),
        entry.entityId ?? '',
        entry.summary_en,
        entry.summary_ar,
        entry.meta ? JSON.stringify(entry.meta) : '',
        entry.prevHash,
        entry.hash,
      ],
    }),
    [tr, dateTime],
  );

  const filterActor = (actorId: string) => {
    setQuery('');
    setParam({ ...Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])), actor: actorId, entry: '' });
    scrollToInPage(document.getElementById('audit-log'));
  };

  const total = countText(rows.length, ENTRY_COUNT, lang);

  return (
    <>
      <PageHeader title={tr(m.title)} subtitle={tr(m.subtitle)} />
      <IntegrityBanner />
      <ArchiveNotice audit={audit} />

      <div id="audit-log" className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Tabs<QuickFilter>
          variant="pills"
          label={tr(m.quickFilters)}
          value={filters.quick}
          onChange={(quick) => setParam({ quick: quick === 'all' ? '' : quick })}
          tabs={QUICK_FILTERS.map((quick) => ({ id: quick, label: tr(QUICK_LABELS[quick]), badge: num(counts[quick]), testId: `quick-${quick}` }))}
        />
        <p className="text-sm text-ink-2" aria-live="polite" data-testid="audit-count">
          {filterCount > 0 ? tr(m.showing, { shown: num(filtered.length), entries: total }) : total}
        </p>
      </div>

      <DataTable
        caption={tr(m.tableCaption)}
        dense
        columns={columns}
        rows={filtered}
        rowKey={(row) => String(row.entry.seq)}
        onRowClick={(row) => setParam({ entry: String(row.entry.seq) })}
        initialSort={{ key: 'time', dir: 'desc' }}
        pageSize={20}
        csv={csv}
        toolbar={
          <>
            <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchAudit)} className="w-full sm:w-72" />
            <Select
              className="w-full sm:w-44"
              aria-label={tr(m.filterDepartment)}
              value={filters.department}
              onChange={(department) => setParam({ department })}
              options={departmentOptions}
            />
            <Select
              className="w-full sm:w-44"
              aria-label={tr(m.filterAction)}
              value={filters.action}
              onChange={(action) => setParam({ action })}
              options={actionOptions}
            />
            <Combobox
              className="w-full sm:w-56"
              aria-label={tr(m.filterActor)}
              options={actorOptions}
              value={filters.actor || null}
              onChange={(actor) => setParam({ actor: actor ?? '' })}
              placeholder={tr(m.anyUser)}
              emptyText={tr(m.noUserMatch)}
              clearable
            />
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <label className="flex min-w-0 flex-1 basis-44 items-center gap-2 text-[13px] text-ink-2 sm:flex-none sm:basis-auto">
                <span className="shrink-0">{tr(common.from)}</span>
                <DateInput
                  className="min-w-0 flex-1 sm:w-40 sm:flex-none"
                  aria-label={tr(m.filterFrom)}
                  value={filters.from}
                  max={filters.to || undefined}
                  invalid={rangeInvalid}
                  onChange={(from) => setParam({ from })}
                />
              </label>
              <label className="flex min-w-0 flex-1 basis-44 items-center gap-2 text-[13px] text-ink-2 sm:flex-none sm:basis-auto">
                <span className="shrink-0">{tr(common.to)}</span>
                <DateInput
                  className="min-w-0 flex-1 sm:w-40 sm:flex-none"
                  aria-label={tr(m.filterTo)}
                  value={filters.to}
                  min={filters.from || undefined}
                  invalid={rangeInvalid}
                  onChange={(to) => setParam({ to })}
                />
              </label>
            </div>
            {filterCount > 0 ? (
              <Button size="sm" variant="ghost" onClick={clearFilters} data-testid="audit-clear">
                {tr(m.clearFilters)}
              </Button>
            ) : null}
            {rangeInvalid ? (
              <p role="alert" className="w-full text-[13px] font-medium text-bad">
                {tr(m.dateRangeInvalid)}
              </p>
            ) : null}
          </>
        }
        empty={
          <EmptyState
            icon={SearchX}
            title={tr(m.noMatchTitle)}
            description={tr(m.noMatchBody)}
            action={
              <Button size="sm" onClick={clearFilters}>
                {tr(m.clearFilters)}
              </Button>
            }
          />
        }
      />

      <ActivitySummary
        rows={rows}
        liveSince={audit.archiveStatus !== 'none' && audit.archiveStatus !== 'loaded' && audit.firstLive ? toOmanDate(audit.firstLive.at) : undefined}
        onSelectActor={filterActor}
      />

      {entryMissing ? (
        <Modal
          open
          onClose={() => setParam({ entry: '' })}
          size="sm"
          title={tr(m.entryNotFoundTitle)}
          footer={
            <Button variant="primary" onClick={() => setParam({ entry: '' })} data-testid="audit-entry-missing-close">
              {tr(common.close)}
            </Button>
          }
        >
          <div className="flex flex-col gap-2 text-sm text-ink-2" data-testid="audit-entry-missing">
            <p>{tr(m.entryNotFoundBody, { seq: ltr(entryParam) })}</p>
            {chainFirst && chainLast ? (
              <p>{tr(m.entryNotFoundRange, { first: ltr(chainFirst.seq), last: ltr(chainLast.seq) })}</p>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {openSeq !== null && openEntryFound ? (
        <EntryDrawer
          seq={openSeq}
          chain={audit.chain}
          anchorHash={audit.anchorHash}
          open
          onClose={() => setParam({ entry: '' })}
          onOpen={(seq) => setParam({ entry: String(seq) })}
          onFilterActor={filterActor}
        />
      ) : null}
    </>
  );
}
