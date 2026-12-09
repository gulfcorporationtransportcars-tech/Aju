import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config";
import { formatDubai, nextRun, parseSchedule } from "../src/schedule";

describe("parseSchedule", () => {
  it("reads Dubai times and intervals", () => {
    expect(parseSchedule("07:00")).toEqual({ kind: "daily", hour: 7, minute: 0 });
    expect(parseSchedule(" 8:30 ")).toEqual({ kind: "daily", hour: 8, minute: 30 });
    expect(parseSchedule("23:59")).toEqual({ kind: "daily", hour: 23, minute: 59 });
    expect(parseSchedule("every 15m")).toEqual({ kind: "every", minutes: 15 });
    expect(parseSchedule("every 2 hours")).toEqual({ kind: "every", minutes: 120 });
  });

  it("refuses anything it can't read", () => {
    for (const bad of ["24:00", "7am", "07:60", "every 0m", "every 3 days", ""]) {
      expect(() => parseSchedule(bad)).toThrow(/Can't read the schedule/);
    }
  });
});

describe("nextRun (Dubai is UTC+4)", () => {
  const at7 = parseSchedule("07:00");

  it("runs later today when 7 am Dubai hasn't passed yet", () => {
    // 01:00 UTC = 05:00 Dubai → today 07:00 Dubai = 03:00 UTC
    expect(nextRun(at7, new Date("2026-12-09T01:00:00Z")).toISOString()).toBe("2026-12-09T03:00:00.000Z");
  });

  it("runs tomorrow when 7 am Dubai has passed, or is exactly now", () => {
    expect(nextRun(at7, new Date("2026-12-09T05:00:00Z")).toISOString()).toBe("2026-12-10T03:00:00.000Z");
    expect(nextRun(at7, new Date("2026-12-09T03:00:00Z")).toISOString()).toBe("2026-12-10T03:00:00.000Z");
  });

  it("uses the Dubai date, not the UTC date, around midnight", () => {
    // 21:30 UTC on the 9th is 01:30 on the 10th in Dubai → 07:00 on the 10th Dubai
    expect(nextRun(at7, new Date("2026-12-09T21:30:00Z")).toISOString()).toBe("2026-12-10T03:00:00.000Z");
    // A job at 02:00 Dubai, asked at 23:00 Dubai (19:00 UTC) → 3 hours later
    expect(nextRun(parseSchedule("02:00"), new Date("2026-12-09T19:00:00Z")).toISOString()).toBe("2026-12-09T22:00:00.000Z");
  });

  it("crosses month and year ends", () => {
    expect(nextRun(at7, new Date("2026-12-31T10:00:00Z")).toISOString()).toBe("2027-01-01T03:00:00.000Z");
  });

  it("lines intervals up with the clock", () => {
    const q = parseSchedule("every 15m");
    expect(nextRun(q, new Date("2026-12-09T10:07:31Z")).toISOString()).toBe("2026-12-09T10:15:00.000Z");
    expect(nextRun(q, new Date("2026-12-09T10:15:00Z")).toISOString()).toBe("2026-12-09T10:30:00.000Z");
  });

  it("prints Dubai time for the logs", () => {
    expect(formatDubai(new Date("2026-12-09T03:00:00Z"))).toBe("2026-12-09 07:00");
  });
});

describe("readConfig", () => {
  const token = "x".repeat(32);

  it("uses sensible defaults", () => {
    const c = readConfig({ WORKER_TOKEN: token });
    expect(c).toMatchObject({ apiUrl: "http://localhost:4000", runOnStart: true });
    expect(c.schedules.documentExpiryAlerts).toEqual({ kind: "daily", hour: 7, minute: 0 });
    expect(c.schedules.pdcReminders).toEqual({ kind: "daily", hour: 8, minute: 30 });
  });

  it("lists every problem at once", () => {
    expect(() => readConfig({ WORKER_TOKEN: "short", API_URL: "api:4000", PDC_REMINDERS_AT: "8.30" })).toThrow(/WORKER_TOKEN[\s\S]*API_URL|API_URL[\s\S]*WORKER_TOKEN/);
    expect(() => readConfig({ WORKER_TOKEN: token, PDC_REMINDERS_AT: "8.30" })).toThrow(/PDC_REMINDERS_AT/);
  });
});
