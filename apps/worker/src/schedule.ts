/**
 * When should a job run next?
 *
 * Jobs run at a time of day in Dubai (Asia/Dubai is UTC+4 all year: the UAE has no daylight
 * saving), or every N minutes. These are pure functions so they are easy to test.
 */

export const DUBAI_OFFSET_MINUTES = 4 * 60;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export type Schedule = { kind: "daily"; hour: number; minute: number } | { kind: "every"; minutes: number };

/**
 * Read a schedule written as "07:00" (every day at 7 am Dubai time) or "every 15m"
 * (every 15 minutes). Throws on anything else, so a typo in the settings stops the worker
 * at start-up instead of silently never running the job.
 */
export function parseSchedule(text: string): Schedule {
  const t = text.trim().toLowerCase();
  const daily = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(t);
  if (daily) return { kind: "daily", hour: Number(daily[1]), minute: Number(daily[2]) };
  const every = /^every\s+(\d+)\s*(m|min|minutes?|h|hours?)$/.exec(t);
  if (every) {
    const n = Number(every[1]);
    const minutes = every[2].startsWith("h") ? n * 60 : n;
    if (minutes >= 1 && minutes <= 24 * 60) return { kind: "every", minutes };
  }
  throw new Error(`Can't read the schedule "${text}". Use a Dubai time like "07:00" or an interval like "every 15m".`);
}

/** The next moment (strictly after `now`) at which the job is due. */
export function nextRun(schedule: Schedule, now: Date, offsetMinutes = DUBAI_OFFSET_MINUTES): Date {
  if (schedule.kind === "every") {
    // Line runs up with the clock (e.g. :00, :15, :30, :45) so restarts don't shift them.
    const step = schedule.minutes * MINUTE;
    return new Date(Math.floor(now.getTime() / step) * step + step);
  }
  const offset = offsetMinutes * MINUTE;
  const localNow = now.getTime() + offset; // milliseconds since epoch, as if UTC were local time
  const localMidnight = Math.floor(localNow / DAY) * DAY;
  let at = localMidnight + (schedule.hour * 60 + schedule.minute) * MINUTE;
  if (at <= localNow) at += DAY;
  return new Date(at - offset);
}

/** "2026-12-09 07:00" in Dubai time, for log lines. */
export function formatDubai(at: Date, offsetMinutes = DUBAI_OFFSET_MINUTES): string {
  return new Date(at.getTime() + offsetMinutes * MINUTE).toISOString().slice(0, 16).replace("T", " ");
}
