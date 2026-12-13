/**
 * The daily site report form — new, or amending a saved report. One report per project per day: date, weather,
 * progress note and issues in both languages, the manpower attendance grid (trade, BOQ item, headcount, hours,
 * daily rate → cost per row and in total) and the BOQ progress updates. On save the labour cost posts to the
 * project's job cost; amending a report posts only the difference.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { CopyPlus, ListPlus, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import {
  Alert,
  BilingualInput,
  Button,
  Combobox,
  DateInput,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Money,
  MoneyInput,
  NumberInput,
  Select,
  useToast,
} from '@/core/ui';
import {
  TRADES,
  WEATHER_OPTIONS,
  addSiteLog,
  errorMessage,
  laborCostOf,
  manDaysOf,
  manpowerRowCost,
  tradeLabels,
  updateSiteLog,
  useConstruction,
  vocab,
  weatherLabels,
  type SiteLog,
  type Trade,
  type Weather,
} from '@/sectors/construction/data';
import {
  blankCrewRow,
  crewDraftsFrom,
  crewRows,
  formatPct,
  formatQty,
  isBlankCrewRow,
  isBlankProgressRow,
  isCompleteCrewRow,
  isCompleteProgressRow,
  ltr,
  previousLog,
  progressRows,
  sortProjects,
  usualRates,
  type CrewDraft,
  type ProgressDraft,
} from '../lib';
import { usePermissions } from '../hooks';
import { m } from '../messages';

export interface SiteLogFormModalProps {
  onClose: () => void;
  /** Amend this report; omitted = a new report. */
  logId?: string;
  /** Preselect this project when it is on site. */
  defaultProjectId?: string;
  /** Preselect this day (a missing day picked on the calendar). */
  defaultDate?: ISODate;
  onSaved?: (log: SiteLog) => void;
  /** Open the report that already exists for the chosen project and day. */
  onOpenExisting?: (log: SiteLog) => void;
}

export function SiteLogFormModal({ onClose, logId, defaultProjectId, defaultDate, onSaved, onOpenExisting }: SiteLogFormModalProps) {
  const { tr, L, date: formatDay, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const data = useConstruction();
  const { employeeId } = usePermissions();
  const today = todayISO();

  const editing = logId ? data.siteLogs.find((log) => log.id === logId) : undefined;
  const liveProjects = useMemo(() => sortProjects(data.projects.filter((project) => project.status === 'active')), [data.projects]);

  const [projectId, setProjectId] = useState(() => {
    if (editing) return editing.projectId;
    if (defaultProjectId && liveProjects.some((project) => project.id === defaultProjectId)) return defaultProjectId;
    // A site engineer reports on their own site; otherwise the project is preselected only when there is no choice.
    const own = liveProjects.filter((project) => project.siteEngineerId === employeeId);
    return own.length === 1 ? own[0]!.id : liveProjects.length === 1 ? liveProjects[0]!.id : '';
  });
  const [date, setDate] = useState<ISODate | ''>(editing?.date ?? defaultDate ?? today);
  const [weather, setWeather] = useState<Weather>(editing?.weather ?? 'clear');
  const [progress, setProgress] = useState({ ar: editing?.progress_ar ?? '', en: editing?.progress_en ?? '' });
  const [issues, setIssues] = useState({ ar: editing?.issues_ar ?? '', en: editing?.issues_en ?? '' });
  const [crew, setCrew] = useState<CrewDraft[]>(() => (editing && editing.manpower.length > 0 ? crewDraftsFrom(editing.manpower) : [blankCrewRow(1)]));
  const [updates, setUpdates] = useState<ProgressDraft[]>(() =>
    (editing?.progressUpdates ?? []).map((update, index) => ({ key: index + 1, boqItemId: update.boqItemId, progressPct: update.progressPct })),
  );
  const [nextKey, setNextKey] = useState(1000);
  const [copiedFrom, setCopiedFrom] = useState<ISODate | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Rows the user has moved on from: only those are flagged as incomplete, never the one being typed.
  const [visited, setVisited] = useState<ReadonlySet<number>>(new Set());
  const leaveRow = (key: number) => setVisited((current) => (current.has(key) ? current : new Set(current).add(key)));

  const project = data.projects.find((candidate) => candidate.id === projectId);
  const boqItems = useMemo(
    () => data.boqItems.filter((item) => item.projectId === projectId).sort((a, b) => a.sort - b.sort),
    [data.boqItems, projectId],
  );
  const rates = useMemo(() => usualRates(data.siteLogs, projectId), [data.siteLogs, projectId]);
  const previous = useMemo(() => (date && projectId ? previousLog(data.siteLogs, projectId, date) : undefined), [data.siteLogs, projectId, date]);
  // The report this form has just saved is not a duplicate of itself while the form closes.
  const [savedId, setSavedId] = useState<string | null>(null);
  const duplicate =
    !editing && date && projectId ? data.siteLogs.find((log) => log.projectId === projectId && log.date === date && log.id !== savedId) : undefined;

  const takeKey = () => {
    setNextKey((key) => key + 1);
    return nextKey;
  };
  const changed = () => setFailure(null);

  /* ------------------------------ attendance ------------------------------ */
  const patchCrew = (key: number, change: Partial<CrewDraft>) => {
    setCrew((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
    changed();
  };
  const pickTrade = (row: CrewDraft, trade: Trade | '') => {
    // The usual rate of the trade fills in while the rate is still empty; a rate already typed is kept.
    const usual = trade ? rates[trade] : undefined;
    patchCrew(row.key, { trade, ...(row.dailyRate === null && usual !== undefined ? { dailyRate: usual } : {}) });
  };
  const addCrewRow = () => {
    const key = takeKey();
    setCrew((current) => [...current, blankCrewRow(key)]);
  };
  const removeCrewRow = (key: number) => {
    setCrew((current) => (current.length > 1 ? current.filter((row) => row.key !== key) : [blankCrewRow(key)]));
    changed();
  };
  const copyPreviousCrew = () => {
    if (!previous) return;
    setCrew(previous.manpower.length > 0 ? crewDraftsFrom(previous.manpower, nextKey) : [blankCrewRow(nextKey)]);
    setNextKey((key) => key + Math.max(1, previous.manpower.length));
    setCopiedFrom(previous.date);
    changed();
  };

  const rows = crewRows(crew);
  const halfFilledCrew = crew.some((row) => !isCompleteCrewRow(row) && !isBlankCrewRow(row));
  // The same functions the store uses, so the form shows — to the baisa — what will be posted.
  const laborCost = laborCostOf(rows);
  const manDays = manDaysOf(rows);
  const headcount = rows.reduce((sum, row) => sum + row.count, 0);
  const costDelta = editing ? laborCost - editing.laborCost : 0;

  /* ---------------------------- progress updates --------------------------- */
  const patchUpdate = (key: number, change: Partial<ProgressDraft>) => {
    setUpdates((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
    changed();
  };
  const addUpdate = (boqItemId: string | null = null) => {
    const item = boqItemId ? boqItems.find((candidate) => candidate.id === boqItemId) : undefined;
    const key = takeKey();
    setUpdates((current) => [...current, { key, boqItemId, progressPct: item ? item.progressPct : null }]);
  };
  const removeUpdate = (key: number) => {
    setUpdates((current) => current.filter((row) => row.key !== key));
    changed();
  };
  // BOQ items the crew worked on today that have no progress row yet.
  const workedOn = [...new Set(crew.map((row) => row.boqItemId).filter((id): id is string => id !== null))].filter(
    (id) => !updates.some((update) => update.boqItemId === id),
  );
  const addWorkedOn = () => {
    setUpdates((current) => [
      ...current,
      ...workedOn.map((id, index) => ({ key: nextKey + index, boqItemId: id, progressPct: boqItems.find((item) => item.id === id)?.progressPct ?? null })),
    ]);
    setNextKey((key) => key + workedOn.length);
  };
  const halfFilledUpdates = updates.some((row) => !isCompleteProgressRow(row) && !isBlankProgressRow(row));

  /* ------------------------------- validation ------------------------------ */
  const dateError = !date
    ? tr(common.required)
    : date > today
      ? tr(errorMessage('future_date'))
      : project && date < project.startDate
        ? tr(m.errBeforeStart, { date: formatDay(project.startDate) })
        : duplicate
          ? tr(errorMessage('duplicate_site_log'))
          : undefined;
  const noteMissing = progress.ar.trim() === '' || progress.en.trim() === '';
  const noteHalf = noteMissing && (progress.ar.trim() !== '' || progress.en.trim() !== '');
  const issuesHalf = (issues.ar.trim() === '') !== (issues.en.trim() === '');
  const valid = projectId !== '' && !dateError && !noteMissing && !issuesHalf && !halfFilledCrew && !halfFilledUpdates;
  // What still stands between the form and the save button, in the order of the form.
  const missing = [
    projectId === '' ? tr(m.missingProject) : null,
    dateError ? tr(m.missingDate) : null,
    noteMissing ? tr(m.missingNote) : null,
    issuesHalf ? tr(m.missingIssues) : null,
    halfFilledCrew ? tr(m.missingCrew) : null,
    halfFilledUpdates ? tr(m.missingUpdates) : null,
  ].filter((text): text is string => text !== null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || !date) return;
    const shared = {
      weather,
      progress_ar: progress.ar,
      progress_en: progress.en,
      issues_ar: issues.ar,
      issues_en: issues.en,
      manpower: rows,
      progressUpdates: progressRows(updates),
    };
    const result = editing ? updateSiteLog(editing.id, shared) : addSiteLog({ projectId, date, ...shared });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    setSavedId(result.value.id);
    const code = project?.code ?? '';
    toast.success(tr(editing ? m.logAmended : m.logSaved, { number: result.value.number }), {
      description: editing
        ? costDelta !== 0
          ? tr(m.logAmendedDelta, { amount: ltr(`${costDelta > 0 ? '+' : '−'}${money(Math.abs(costDelta))}`), code })
          : undefined
        : tr(m.logSavedPosted, { amount: money(result.value.laborCost), code }),
    });
    onClose();
    onSaved?.(result.value);
  };

  const title = editing ? tr(m.amendLogTitle, { number: editing.number }) : tr(m.newLog);

  if (!editing && liveProjects.length === 0) {
    return (
      <Modal open onClose={onClose} size="md" title={title} footer={<Button onClick={onClose}>{tr(common.close)}</Button>}>
        <EmptyState title={tr(m.noLiveProjectsTitle)} description={tr(m.noLiveProjectsBody)} />
      </Modal>
    );
  }

  const footer = (
    <>
      <Button onClick={onClose}>{tr(common.cancel)}</Button>
      <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="site-log-submit">
        {editing ? tr(m.saveAmendment) : tr(m.saveLog)}
      </Button>
    </>
  );

  return (
    <Modal open onClose={onClose} size="xl" title={title} description={editing ? tr(m.amendLogIntro) : tr(m.newLogIntro)} footer={footer}>
      <form id={formId} onSubmit={submit} className="flex flex-col gap-6" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_11rem]">
          <Field label={tr(vocab.project)} required>
            <Select
              name="project"
              value={projectId}
              onChange={(value) => {
                setProjectId(value);
                // Attendance and progress rows point at BOQ items of the project they were typed for.
                setCrew((current) => current.map((row) => ({ ...row, boqItemId: null })));
                setUpdates([]);
                setCopiedFrom(null);
                changed();
              }}
              disabled={Boolean(editing)}
              placeholder={tr(m.chooseProject)}
              options={(editing && project ? [project] : liveProjects).map((candidate) => ({ value: candidate.id, label: `${candidate.code} ${L(candidate)}` }))}
            />
          </Field>
          <Field label={tr(m.reportDate)} required error={dateError}>
            <DateInput
              name="date"
              value={date}
              onChange={(value) => {
                setDate(value);
                changed();
              }}
              max={today}
              {...(project ? { min: project.startDate } : {})}
              disabled={Boolean(editing)}
            />
          </Field>
          <Field label={tr(vocab.weather)} required>
            <Select
              name="weather"
              value={weather}
              onChange={(value) => {
                setWeather(value as Weather);
                changed();
              }}
              options={WEATHER_OPTIONS.map((value) => ({ value, label: tr(weatherLabels[value]) }))}
            />
          </Field>
        </div>
        {duplicate && onOpenExisting ? (
          <Alert
            tone="warn"
            title={tr(m.duplicateTitle, { number: duplicate.number })}
            action={
              <Button size="sm" onClick={() => onOpenExisting(duplicate)}>
                {tr(m.openExistingLog)}
              </Button>
            }
          >
            {tr(m.duplicateBody)}
          </Alert>
        ) : null}

        <BilingualInput
          label={tr(m.progressNote)}
          value={progress}
          onChange={(value) => {
            setProgress(value);
            changed();
          }}
          multiline
          required
          hint={tr(m.progressNoteHint)}
          error={noteHalf ? tr(m.errProgressNote) : undefined}
        />
        <BilingualInput
          label={tr(m.issuesDelays)}
          value={issues}
          onChange={(value) => {
            setIssues(value);
            changed();
          }}
          multiline
          hint={tr(m.issuesHint)}
          error={issuesHalf ? tr(m.errIssuesBoth) : undefined}
        />

        {/* ------------------------------ attendance ------------------------------ */}
        <section className="flex flex-col gap-2" aria-labelledby={`${formId}crew`}>
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <h3 id={`${formId}crew`} className="text-sm font-semibold text-ink">
                {tr(m.attendance)}
              </h3>
              <p className="text-[13px] text-ink-2">{tr(m.attendanceHint)}</p>
            </div>
            {previous && !editing ? (
              <Button size="sm" icon={CopyPlus} onClick={copyPreviousCrew}>
                {tr(m.copyCrew, { date: formatDay(previous.date, 'short') })}
              </Button>
            ) : null}
          </div>
          {copiedFrom ? <p className="text-[13px] text-ink-2">{tr(m.crewCopied, { date: formatDay(copiedFrom) })}</p> : null}

          <div className="hidden gap-2 px-3 text-xs font-semibold text-ink-2 lg:grid lg:grid-cols-[9rem_minmax(0,1fr)_4.5rem_4.5rem_7rem_5.5rem_2.25rem]">
            <span>{tr(m.trade)}</span>
            <span>{tr(m.workedOn)}</span>
            <span>{tr(vocab.headcount)}</span>
            <span>{tr(m.hours)}</span>
            <span>{tr(vocab.dailyRate)}</span>
            <span className="ltr:text-end rtl:text-start">{tr(m.rowCost)}</span>
            <span />
          </div>
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {crew.map((row, index) => {
              const number = index + 1;
              const complete = isCompleteCrewRow(row);
              const incomplete = visited.has(row.key) && !complete && !isBlankCrewRow(row);
              return (
                <li
                  key={row.key}
                  className="px-3 py-2.5"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) leaveRow(row.key);
                  }}
                >
                  <div className="grid grid-cols-6 gap-2 lg:grid-cols-[9rem_minmax(0,1fr)_4.5rem_4.5rem_7rem_5.5rem_2.25rem] lg:items-center">
                    <div className="col-span-5 lg:col-span-1">
                      <Select
                        aria-label={tr(m.tradeOfRow, { n: number })}
                        value={row.trade}
                        onChange={(value) => pickTrade(row, value as Trade | '')}
                        placeholder={tr(m.chooseTrade)}
                        invalid={incomplete && row.trade === ''}
                        options={TRADES.map((trade) => ({ value: trade, label: tr(tradeLabels[trade]) }))}
                      />
                    </div>
                    <div className="col-span-1 flex justify-end lg:order-last">
                      <IconButton icon={Trash2} label={tr(m.removeCrewRow, { n: number })} onClick={() => removeCrewRow(row.key)} />
                    </div>
                    <div className="col-span-6 lg:col-span-1">
                      <Combobox
                        aria-label={tr(m.boqItemOfRow, { n: number })}
                        value={row.boqItemId}
                        onChange={(value) => patchCrew(row.key, { boqItemId: value })}
                        clearable
                        disabled={projectId === ''}
                        placeholder={tr(m.generalSite)}
                        options={boqItems.map((item) => ({ value: item.id, label: `${item.code} ${L(item, 'description')}` }))}
                      />
                    </div>
                    <label className="col-span-2 flex flex-col gap-1 lg:col-span-1">
                      <span className="text-xs text-ink-2 lg:hidden">{tr(vocab.headcount)}</span>
                      <NumberInput
                        aria-label={tr(m.headcountOfRow, { n: number })}
                        value={row.count}
                        onChange={(value) => patchCrew(row.key, { count: value })}
                        min={1}
                        max={999}
                        invalid={incomplete && row.count === null}
                      />
                    </label>
                    <label className="col-span-2 flex flex-col gap-1 lg:col-span-1">
                      <span className="text-xs text-ink-2 lg:hidden">{tr(m.hours)}</span>
                      <NumberInput
                        aria-label={tr(m.hoursOfRow, { n: number })}
                        value={row.hours}
                        onChange={(value) => patchCrew(row.key, { hours: value })}
                        min={0.5}
                        max={24}
                        step={0.5}
                        decimals={1}
                        invalid={incomplete && row.hours === null}
                      />
                    </label>
                    <label className="col-span-2 flex flex-col gap-1 lg:col-span-1">
                      <span className="text-xs text-ink-2 lg:hidden">{tr(vocab.dailyRate)}</span>
                      <MoneyInput
                        aria-label={tr(m.rateOfRow, { n: number })}
                        value={row.dailyRate}
                        onChange={(value) => patchCrew(row.key, { dailyRate: value })}
                        invalid={incomplete && row.dailyRate === null}
                      />
                    </label>
                    <p className="col-span-6 flex items-baseline justify-between gap-2 text-sm lg:col-span-1 lg:block lg:ltr:text-end lg:rtl:text-start">
                      <span className="text-xs text-ink-2 lg:hidden">{tr(m.rowCost)}</span>
                      {complete ? (
                        <Money value={manpowerRowCost({ count: row.count!, hours: row.hours!, dailyRate: row.dailyRate! })} plain className="font-medium" />
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </p>
                  </div>
                  {incomplete ? <p className="mt-2 text-[13px] font-medium text-bad">{tr(m.crewRowIncomplete)}</p> : null}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <Button size="sm" icon={Plus} onClick={addCrewRow}>
              {tr(m.addCrewRow)}
            </Button>
            <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
              <div className="flex items-baseline gap-2">
                <dt className="text-ink-2">{tr(vocab.headcount)}</dt>
                <dd className="num font-semibold">{headcount}</dd>
              </div>
              <div className="flex items-baseline gap-2">
                <dt className="text-ink-2">{tr(vocab.manDays)}</dt>
                <dd className="num font-semibold">{formatQty(manDays)}</dd>
              </div>
              <div className="flex items-baseline gap-2">
                <dt className="text-ink-2">{tr(m.labourCost)}</dt>
                <dd>
                  <Money value={laborCost} strong />
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* ---------------------------- progress updates --------------------------- */}
        <section className="flex flex-col gap-2" aria-labelledby={`${formId}boq`}>
          <div>
            <h3 id={`${formId}boq`} className="text-sm font-semibold text-ink">
              {tr(m.boqProgress)}
            </h3>
            <p className="text-[13px] text-ink-2">{tr(m.boqProgressHint)}</p>
          </div>
          {updates.length > 0 ? (
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {updates.map((row, index) => {
                const number = index + 1;
                const item = row.boqItemId ? boqItems.find((candidate) => candidate.id === row.boqItemId) : undefined;
                const taken = new Set(updates.filter((other) => other.key !== row.key && other.boqItemId).map((other) => other.boqItemId));
                const superseded = Boolean(item?.progressAsOf && date && item.progressAsOf > date);
                const lower = item && row.progressPct !== null && row.progressPct < item.progressPct;
                const incomplete = visited.has(row.key) && !isCompleteProgressRow(row);
                return (
                  <li
                    key={row.key}
                    className="px-3 py-3"
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget)) leaveRow(row.key);
                    }}
                  >
                    <div className="grid grid-cols-[minmax(0,1fr)_2.25rem] gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_7rem_2.25rem] md:items-center">
                      <Combobox
                        aria-label={tr(m.boqItemOfUpdate, { n: number })}
                        value={row.boqItemId}
                        onChange={(value) => {
                          const next = value ? boqItems.find((candidate) => candidate.id === value) : undefined;
                          patchUpdate(row.key, { boqItemId: value, progressPct: next ? next.progressPct : null });
                        }}
                        placeholder={tr(m.chooseBoqItem)}
                        invalid={incomplete && row.boqItemId === null}
                        options={boqItems.map((candidate) => ({
                          value: candidate.id,
                          label: `${candidate.code} ${L(candidate, 'description')}`,
                          hint: formatPct(candidate.progressPct),
                          disabled: taken.has(candidate.id),
                        }))}
                      />
                      <div className="flex justify-end md:order-last">
                        <IconButton icon={Trash2} label={tr(m.removeUpdate, { n: number })} onClick={() => removeUpdate(row.key)} />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(row.progressPct ?? 0)}
                        onChange={(event) => patchUpdate(row.key, { progressPct: Number(event.target.value) })}
                        disabled={!item}
                        aria-label={tr(m.sliderOfUpdate, { n: number })}
                        className="col-span-2 h-6 w-full min-w-0 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50 md:col-span-1"
                      />
                      <div className="col-span-2 md:col-span-1">
                        <NumberInput
                          aria-label={tr(m.newPctOfUpdate, { n: number })}
                          value={row.progressPct}
                          onChange={(value) => patchUpdate(row.key, { progressPct: value })}
                          min={0}
                          max={100}
                          decimals={1}
                          suffix="%"
                          disabled={!item}
                          invalid={incomplete && row.progressPct === null}
                        />
                      </div>
                    </div>
                    {item ? (
                      <p className="mt-1.5 text-[13px] text-ink-2">
                        {tr(m.currentProgress, { pct: formatPct(item.progressPct) })}
                        {item.progressAsOf ? ` ${tr(m.asOf, { date: formatDay(item.progressAsOf, 'short') })}` : ''}
                      </p>
                    ) : null}
                    {superseded && item?.progressAsOf ? (
                      <p className="mt-1.5 flex items-start gap-1.5 text-[13px] font-medium text-warn">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>{tr(m.supersededWarning, { date: formatDay(item.progressAsOf) })}</span>
                      </p>
                    ) : lower && item ? (
                      <p className="mt-1.5 flex items-start gap-1.5 text-[13px] font-medium text-warn">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>{tr(m.lowerWarning, { pct: formatPct(item.progressPct) })}</span>
                      </p>
                    ) : null}
                    {incomplete ? <p className="mt-1.5 text-[13px] font-medium text-bad">{tr(m.updateIncomplete)}</p> : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-line px-3 py-3 text-[13px] text-ink-2">{tr(m.noUpdatesYet)}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={Plus} onClick={() => addUpdate()} disabled={projectId === '' || updates.length >= boqItems.length}>
              {tr(m.addUpdate)}
            </Button>
            {workedOn.length > 0 ? (
              <Button size="sm" icon={ListPlus} onClick={addWorkedOn}>
                {tr(m.addWorkedOn)}
              </Button>
            ) : null}
          </div>
        </section>

        <div className="rounded-lg border border-line bg-canvas px-4 py-3">
          <p className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm">
            <span className="text-ink-2">{editing ? tr(m.labourCostAfter) : tr(m.labourCostToPost)}</span>
            <Money value={laborCost} strong className="text-base" />
          </p>
          <p className="mt-1 text-[13px] text-ink-2">
            {editing
              ? costDelta === 0
                ? tr(m.amendNoDelta)
                : tr(m.amendDelta, { amount: ltr(`${costDelta > 0 ? '+' : '−'}${money(Math.abs(costDelta))}`), code: project?.code ?? '' })
              : rows.length === 0
                ? tr(m.noAttendanceNote)
                : tr(m.postNote, { code: project?.code ?? '—' })}
          </p>
          {missing.length > 0 ? (
            <div className="mt-2 border-t border-line pt-2 text-[13px] text-ink-2">
              <p className="font-medium text-ink">{tr(m.beforeSaving)}</p>
              <ul className="mt-1 list-disc ps-5">
                {missing.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
