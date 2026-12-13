/** Hooks shared by the logistics modules. */
import { useCallback } from 'react';
import { addDays, todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import type { ISODateTime } from '@/core/types';
import { sharedMessages as m } from './messages';

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A compact date and time for cards and dense rows: "today 14:30",
 * "tomorrow 07:00", "yesterday 23:10", otherwise the numeric date and the
 * time (Oman time). `capitalised` is for a value that stands alone in a cell
 * rather than inside a sentence ("Today 14:30").
 */
export function useDayTime({ capitalised = false }: { capitalised?: boolean } = {}): (instant: ISODateTime | null | undefined) => string {
  const { tr, date, time } = useI18n();
  return useCallback(
    (instant) => {
      if (!instant) return '—';
      const day = toOmanDate(instant);
      const today = todayISO();
      const word = day === today ? tr(m.dayToday) : day === addDays(today, 1) ? tr(m.dayTomorrow) : day === addDays(today, -1) ? tr(m.dayYesterday) : null;
      const label = word === null ? date(instant, 'short') : capitalised ? capitalise(word) : word;
      return `${label} ${time(instant)}`;
    },
    [tr, date, time, capitalised],
  );
}
