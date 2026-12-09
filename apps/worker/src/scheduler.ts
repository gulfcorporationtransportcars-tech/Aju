import { formatDubai, nextRun, Schedule } from "./schedule";

export interface Job {
  name: string;
  schedule: Schedule;
  run: () => Promise<unknown>;
}

export interface Logger {
  info: (msg: string, data?: Record<string, unknown>) => void;
  error: (msg: string, data?: Record<string, unknown>) => void;
}

export interface SchedulerOptions {
  logger: Logger;
  /** Run every job once right after start (catches up after a restart or a deploy). */
  runOnStart?: boolean;
  /** Called about once a minute while the scheduler is alive (the Docker health check reads it). */
  heartbeat?: () => void;
  now?: () => Date;
}

/**
 * A small in-process scheduler: one timer per job, set for the job's next due time.
 *
 * - A job never runs twice at the same time: if it is still busy when it is due again,
 *   that run is skipped (and logged).
 * - A failing job is logged and tried again at its next due time; other jobs carry on.
 * - Timers are re-armed at most an hour ahead, so a laptop that slept or a clock change
 *   can't push a job out by days.
 *
 * This is enough for a single worker. To run several workers, or to add queues
 * (broadcasts, PDF reports, ad-platform sync), switch to BullMQ + Redis as described in
 * docs/01-architecture.md: the job functions stay the same.
 */
export class Scheduler {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly running = new Set<string>();
  private readonly announced = new Map<string, number>();
  private heartbeatTimer?: NodeJS.Timeout;
  private stopped = true;
  private readonly now: () => Date;

  constructor(
    private readonly jobs: Job[],
    private readonly opts: SchedulerOptions,
  ) {
    this.now = opts.now ?? (() => new Date());
    const names = new Set<string>();
    for (const j of jobs) {
      if (names.has(j.name)) throw new Error(`Two jobs are called ${j.name}`);
      names.add(j.name);
    }
  }

  start() {
    this.stopped = false;
    for (const job of this.jobs) {
      if (this.opts.runOnStart) void this.runNow(job.name);
      this.arm(job);
    }
    if (this.opts.heartbeat) {
      this.opts.heartbeat();
      this.heartbeatTimer = setInterval(() => this.opts.heartbeat!(), 60_000);
    }
  }

  stop() {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
  }

  /** True while any job is running (used to wait before shutting down). */
  get busy() {
    return this.running.size > 0;
  }

  /** Run a job now, unless it is already running. Resolves when it has finished. */
  async runNow(name: string): Promise<"ok" | "failed" | "skipped"> {
    const job = this.jobs.find((j) => j.name === name);
    if (!job) throw new Error(`No job called ${name}`);
    if (this.running.has(name)) {
      this.opts.logger.info("job still running, skipped this turn", { job: name });
      return "skipped";
    }
    this.running.add(name);
    const started = Date.now();
    try {
      const result = await job.run();
      this.opts.logger.info("job done", { job: name, ms: Date.now() - started, result: summarise(result) });
      return "ok";
    } catch (e) {
      this.opts.logger.error("job failed", { job: name, ms: Date.now() - started, error: e instanceof Error ? e.message : String(e) });
      return "failed";
    } finally {
      this.running.delete(name);
    }
  }

  private arm(job: Job) {
    if (this.stopped) return;
    const due = nextRun(job.schedule, this.now());
    const wait = Math.max(0, due.getTime() - this.now().getTime());
    if (this.announced.get(job.name) !== due.getTime()) {
      this.announced.set(job.name, due.getTime());
      this.opts.logger.info("job scheduled", { job: job.name, at: `${formatDubai(due)} Dubai` });
    }
    const MAX_WAIT = 60 * 60_000;
    if (wait > MAX_WAIT) {
      // Too far ahead: check again in an hour and re-work out the due time then.
      this.timers.set(job.name, setTimeout(() => this.arm(job), MAX_WAIT));
      return;
    }
    this.timers.set(
      job.name,
      setTimeout(() => {
        void this.runNow(job.name).finally(() => this.arm(job));
      }, wait),
    );
  }
}

/** Keep log lines short: counts instead of long lists. */
function summarise(result: unknown): unknown {
  if (!result || typeof result !== "object") return result;
  return Object.fromEntries(Object.entries(result as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? v.length : v && typeof v === "object" ? summarise(v) : v]));
}
