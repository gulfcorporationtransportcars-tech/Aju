import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JobClient } from "../src/api";
import { parseSchedule } from "../src/schedule";
import { Logger, Scheduler } from "../src/scheduler";

const quietLogger = (): Logger & { lines: { level: string; msg: string; data?: Record<string, unknown> }[] } => {
  const lines: { level: string; msg: string; data?: Record<string, unknown> }[] = [];
  return { lines, info: (msg, data) => lines.push({ level: "info", msg, data }), error: (msg, data) => lines.push({ level: "error", msg, data }) };
};

describe("Scheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T02:59:00Z")); // 06:59 in Dubai
  });
  afterEach(() => vi.useRealTimers());

  it("runs a daily job at its Dubai time, then again the next day", async () => {
    const run = vi.fn().mockResolvedValue({ sent: [1, 2] });
    const s = new Scheduler([{ name: "alerts", schedule: parseSchedule("07:00"), run }], { logger: quietLogger() });
    s.start();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000); // 07:00
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000 - 1_000);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000); // 07:00 the next day
    expect(run).toHaveBeenCalledTimes(2);
    s.stop();
  });

  it("runs every job once at start when asked to", async () => {
    const a = vi.fn().mockResolvedValue(null);
    const b = vi.fn().mockResolvedValue(null);
    const s = new Scheduler(
      [
        { name: "a", schedule: parseSchedule("07:00"), run: a },
        { name: "b", schedule: parseSchedule("08:30"), run: b },
      ],
      { logger: quietLogger(), runOnStart: true },
    );
    s.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    s.stop();
  });

  it("never runs the same job twice at once", async () => {
    let finish!: () => void;
    const run = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const logger = quietLogger();
    const s = new Scheduler([{ name: "slow", schedule: parseSchedule("every 1m"), run }], { logger });
    s.start();
    await vi.advanceTimersByTimeAsync(60_000); // first run starts at 03:00:00 and keeps going
    expect(run).toHaveBeenCalledTimes(1);
    expect(await s.runNow("slow")).toBe("skipped");
    expect(s.busy).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.busy).toBe(false);
    expect(logger.lines.some((l) => l.msg === "job still running, skipped this turn")).toBe(true);
    s.stop();
  });

  it("logs a failing job and keeps the others going", async () => {
    const logger = quietLogger();
    const bad = vi.fn().mockRejectedValue(new Error("API down"));
    const good = vi.fn().mockResolvedValue({ checked: 3, sent: [] });
    const s = new Scheduler(
      [
        { name: "bad", schedule: parseSchedule("07:00"), run: bad },
        { name: "good", schedule: parseSchedule("07:00"), run: good },
      ],
      { logger },
    );
    s.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(good).toHaveBeenCalledTimes(1);
    expect(logger.lines).toContainEqual(expect.objectContaining({ level: "error", msg: "job failed", data: expect.objectContaining({ job: "bad", error: "API down" }) }));
    expect(logger.lines).toContainEqual(expect.objectContaining({ msg: "job done", data: expect.objectContaining({ job: "good", result: { checked: 3, sent: 0 } }) }));
    // tried again the next day
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(bad).toHaveBeenCalledTimes(2);
    s.stop();
  });

  it("stops cleanly and writes a heartbeat every minute", async () => {
    const run = vi.fn().mockResolvedValue(null);
    const heartbeat = vi.fn();
    const s = new Scheduler([{ name: "x", schedule: parseSchedule("every 5m"), run }], { logger: quietLogger(), heartbeat });
    s.start();
    expect(heartbeat).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(heartbeat).toHaveBeenCalledTimes(4);
    s.stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(run).toHaveBeenCalledTimes(0 + 1); // only the 03:00 run before stop
    expect(heartbeat).toHaveBeenCalledTimes(4);
  });

  it("refuses two jobs with the same name", () => {
    const run = vi.fn();
    expect(() => new Scheduler([{ name: "a", schedule: parseSchedule("07:00"), run }, { name: "a", schedule: parseSchedule("08:00"), run }], { logger: quietLogger() })).toThrow(/Two jobs/);
  });
});

describe("JobClient", () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  it("sends the worker token to the job route", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok({ job: "pdc-reminders", result: { reminded: [] } }));
    const client = new JobClient({ apiUrl: "http://api:4000/", token: "t".repeat(32), fetchImpl });
    expect(await client.run("pdc-reminders")).toEqual({ job: "pdc-reminders", result: { reminded: [] } });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("http://api:4000/api/v1/internal/jobs/pdc-reminders");
    expect(init).toMatchObject({ method: "POST", headers: { "X-Worker-Token": "t".repeat(32) } });
  });

  it("retries while the API is restarting, but not on a wrong token", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const flaky = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(new Response("busy", { status: 503 })).mockResolvedValueOnce(ok({ ok: true }));
    expect(await new JobClient({ apiUrl: "http://api:4000", token: "t", fetchImpl: flaky, sleep }).run("x")).toEqual({ ok: true });
    expect(flaky).toHaveBeenCalledTimes(3);

    const denied = vi.fn().mockResolvedValue(new Response("no", { status: 401 }));
    await expect(new JobClient({ apiUrl: "http://api:4000", token: "t", fetchImpl: denied, sleep }).run("x")).rejects.toThrow(/401/);
    expect(denied).toHaveBeenCalledTimes(1);
  });
});
