/**
 * The site diary of one project as a month calendar, Saturday first. A day with a report shows the weather, the
 * headcount and the labour cost and opens the report; a working day of a live site without a report is marked
 * "No report" and — for those who may write one — opens the form on that day; Fridays are the rest day.
 */
import { CircleDashed, Plus, Users } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import type { ISODate } from '@/core/types';
import { Money, cn } from '@/core/ui';
import { weatherLabels, type Project, type SiteLog } from '@/sectors/construction/data';
import { WEATHER_ICON, WEEK_COLUMNS, diaryDayKind, monthWeeks } from '../lib';
import { m } from '../messages';

const WEEKDAY = [m.sunday, m.monday, m.tuesday, m.wednesday, m.thursday, m.friday, m.saturday] as const;
const WEEKDAY_NARROW = [m.sundayNarrow, m.mondayNarrow, m.tuesdayNarrow, m.wednesdayNarrow, m.thursdayNarrow, m.fridayNarrow, m.saturdayNarrow] as const;

export interface DiaryEntry {
  log: SiteLog;
  headcount: number;
}

export interface SiteDiaryCalendarProps {
  project: Project;
  /** `YYYY-MM`. */
  month: string;
  entries: ReadonlyMap<ISODate, DiaryEntry>;
  today: ISODate;
  /** The signed-in role may write a report and the project is on site. */
  canLog: boolean;
  onOpen: (log: SiteLog) => void;
  onNew: (date: ISODate) => void;
}

export function SiteDiaryCalendar({ project, month, entries, today, canLog, onOpen, onNew }: SiteDiaryCalendarProps) {
  const { tr, date, money, month: monthName } = useI18n();
  const weeks = monthWeeks(month);
  const dayNumber = (day: ISODate) => String(Number(day.slice(8, 10)));
  const cellBase = 'flex h-full min-h-16 w-full flex-col gap-1 rounded-md border p-1.5 text-start sm:min-h-24 sm:p-2';

  return (
    <div className="flex flex-col gap-3">
      <table className="w-full table-fixed border-separate border-spacing-1" aria-label={tr(m.diaryOf, { month: monthName(month, 'long') })}>
        <thead>
          <tr>
            {WEEK_COLUMNS.map((weekday) => (
              <th key={weekday} scope="col" className={cn('pb-1 text-center text-xs font-semibold', weekday === 5 ? 'text-ink-3' : 'text-ink-2')}>
                <abbr title={tr(WEEKDAY[weekday]!)} className="no-underline">
                  <span className="hidden sm:inline">{tr(WEEKDAY[weekday]!)}</span>
                  <span className="sm:hidden" aria-hidden="true">
                    {tr(WEEKDAY_NARROW[weekday]!)}
                  </span>
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, index) => (
            <tr key={index}>
              {week.map((day, slot) => {
                if (!day) return <td key={slot} aria-hidden="true" />;
                const entry = entries.get(day);
                const kind = diaryDayKind(day, project, Boolean(entry), today);
                const isToday = day === today;
                const number = (
                  <span className={cn('num text-[13px] leading-none font-semibold', isToday && 'rounded-sm bg-accent px-1 py-0.5 text-accent-fg')}>{dayNumber(day)}</span>
                );
                const full = date(day, 'weekday');

                if (entry) {
                  const WeatherIcon = WEATHER_ICON[entry.log.weather];
                  return (
                    <td key={slot} className="p-0 align-top">
                      <button
                        type="button"
                        onClick={() => onOpen(entry.log)}
                        aria-label={tr(m.dayLoggedAria, { date: full, n: entry.headcount, amount: money(entry.log.laborCost) })}
                        className={cn(cellBase, 'border-line bg-surface transition-colors hover:border-accent hover:bg-accent-soft/50')}
                      >
                        <span className="flex w-full items-center justify-between gap-1">
                          {number}
                          <WeatherIcon className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                          <span className="sr-only">{tr(weatherLabels[entry.log.weather])}</span>
                        </span>
                        <span className="flex items-center gap-1 text-sm font-medium text-ink">
                          <Users className="size-3.5 shrink-0 text-accent-ink" aria-hidden="true" />
                          <span className="num">{entry.headcount}</span>
                        </span>
                        <Money value={entry.log.laborCost} plain className="hidden self-start text-xs text-ink-2 sm:inline" />
                      </button>
                    </td>
                  );
                }

                if (kind === 'missing' || kind === 'due') {
                  // A past working day without a report is flagged; today's report is simply still to come.
                  const late = kind === 'missing';
                  const Icon = canLog ? Plus : CircleDashed;
                  const body = (
                    <>
                      <span className="flex w-full items-center justify-between gap-1">
                        {number}
                        <Icon className={cn('size-3.5 shrink-0', late ? 'text-warn' : 'text-accent-ink')} aria-hidden="true" />
                      </span>
                      <span className={cn('hidden text-xs font-medium sm:inline', late ? 'text-warn' : 'text-ink-2')}>{late ? tr(m.noReport) : tr(m.dueToday)}</span>
                    </>
                  );
                  const surface = late ? 'border-dashed border-warn/60 bg-warn-soft/40' : 'border-dashed border-accent/60 bg-surface';
                  return (
                    <td key={slot} className="p-0 align-top">
                      {canLog ? (
                        <button
                          type="button"
                          onClick={() => onNew(day)}
                          aria-label={tr(late ? m.dayMissingAddAria : m.dayDueAddAria, { date: full })}
                          className={cn(cellBase, surface, 'transition-colors', late ? 'hover:border-warn hover:bg-warn-soft' : 'hover:border-accent hover:bg-accent-soft/50')}
                        >
                          {body}
                        </button>
                      ) : (
                        <div className={cn(cellBase, surface)} aria-label={tr(late ? m.dayMissingAria : m.dayDueAria, { date: full })} role="img">
                          {body}
                        </div>
                      )}
                    </td>
                  );
                }

                return (
                  <td key={slot} className="p-0 align-top">
                    <div className={cn(cellBase, kind === 'rest' ? 'border-transparent bg-sunken/60 text-ink-3' : 'border-line/60 text-ink-3')}>
                      {number}
                      {kind === 'rest' ? <span className="hidden text-xs sm:inline">{tr(m.restDay)}</span> : null}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-ink-2">
        <li className="flex items-center gap-1.5">
          <Users className="size-3.5 text-accent-ink" aria-hidden="true" />
          {tr(m.legendLogged)}
        </li>
        <li className="flex items-center gap-1.5">
          <CircleDashed className="size-3.5 text-warn" aria-hidden="true" />
          {tr(m.legendMissing)}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-sunken" aria-hidden="true" />
          {tr(m.legendRest)}
        </li>
      </ul>
    </div>
  );
}
