import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  addMonths,
  arabicDays,
  atOmanTime,
  daysBetween,
  daysUntil,
  endOfMonth,
  expiryStatus,
  fiscalMonths,
  fiscalYearOf,
  fiscalYearRange,
  formatDate,
  formatDaysLeft,
  formatElapsed,
  formatMonth,
  formatTime,
  monthKey,
  omanHour,
  todayISO,
  toOmanDate,
} from '../date';

describe('date — Oman time & fiscal year', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T21:30:00Z')); // 01:30 on 13 Dec in Oman
  });
  afterEach(() => vi.useRealTimers());

  it('uses the Oman calendar date (UTC+4)', () => {
    expect(todayISO()).toBe('2026-12-13');
    expect(toOmanDate('2026-12-31T20:00:00Z')).toBe('2027-01-01');
    expect(omanHour('2026-12-12T21:30:00Z')).toBe(1);
  });

  it('does calendar arithmetic', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30);
    expect(daysUntil('2026-12-20')).toBe(7);
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
    expect(monthKey('2026-12-31T21:00:00Z')).toBe('2027-01');
    expect(atOmanTime('2026-12-13', 9, 30)).toBe('2026-12-13T05:30:00.000Z');
  });

  it('aligns the fiscal year to 1 Jan – 31 Dec', () => {
    expect(fiscalYearOf('2026-12-31')).toBe(2026);
    expect(fiscalYearOf('2027-01-01')).toBe(2027);
    expect(fiscalYearRange(2026)).toEqual({ start: '2026-01-01', end: '2026-12-31' });
    expect(fiscalMonths(2026)).toHaveLength(12);
    expect(fiscalMonths(2026)[11]).toBe('2026-12');
  });

  it('classifies document expiry', () => {
    expect(expiryStatus('2026-12-12')).toBe('expired');
    expect(expiryStatus('2026-12-13')).toBe('critical');
    expect(expiryStatus('2026-12-20')).toBe('critical');
    expect(expiryStatus('2027-01-05')).toBe('warning');
    expect(expiryStatus('2027-03-01')).toBe('ok');
    expect(expiryStatus(null)).toBe('ok');
  });

  it('formats in both languages with Latin digits', () => {
    expect(formatDate('2026-12-13', 'en')).toBe('13 Dec 2026');
    expect(formatDate('2026-12-13', 'ar')).toMatch(/13/);
    expect(formatDate('2026-12-13', 'ar')).toMatch(/ديسمبر/);
    expect(formatDate('2026-12-13', 'ar')).not.toMatch(/[٠-٩]/);
    expect(formatTime('2026-12-12T21:30:00Z', 'en')).toBe('01:30');
    expect(formatMonth('2026-12', 'en')).toBe('Dec 2026');
    expect(formatElapsed(125)).toBe('02:05');
    expect(formatElapsed(3725)).toBe('1:02:05');
  });
});

describe('date — Arabic day plurals', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T21:30:00Z')); // 13 Dec in Oman
  });
  afterEach(() => vi.useRealTimers());

  it('picks the plural form by count', () => {
    expect(arabicDays(2)).toBe('يومين');
    expect(arabicDays(3)).toBe('3 أيام');
    expect(arabicDays(10)).toBe('10 أيام');
    expect(arabicDays(11)).toBe('11 يوماً');
    expect(arabicDays(45)).toBe('45 يوماً');
    expect(arabicDays(100)).toBe('100 يوم');
    expect(arabicDays(105)).toBe('105 أيام');
    expect(arabicDays(365)).toBe('365 يوماً');
  });

  it('uses it for days remaining and days overdue', () => {
    expect(formatDaysLeft(addDays(todayISO(), 2), 'ar')).toBe('بعد يومين');
    expect(formatDaysLeft(addDays(todayISO(), 5), 'ar')).toBe('بعد 5 أيام');
    expect(formatDaysLeft(addDays(todayISO(), 45), 'ar')).toBe('بعد 45 يوماً');
    expect(formatDaysLeft(addDays(todayISO(), -5), 'ar')).toBe('منتهي منذ 5 أيام');
    expect(formatDaysLeft(addDays(todayISO(), -2), 'ar')).toBe('منتهي منذ يومين');
    expect(formatDaysLeft(addDays(todayISO(), 5), 'en')).toBe('in 5 days');
  });
});
