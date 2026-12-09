/**
 * LUXORA Hub worker: runs the scheduled jobs.
 *
 * | Job                     | Default (Dubai time) | What it does                                            |
 * |-------------------------|----------------------|---------------------------------------------------------|
 * | document-expiry-alerts  | 07:00 every day      | Licence / visa / permit alerts at 90, 60, 30, 7, 0 days  |
 * | pdc-reminders           | 08:30 every day      | Cheques due within 3 days: remind Accounts and Manager   |
 *
 * Each job is idempotent in the API (an alert or reminder is never sent twice), so it is
 * safe to restart the worker or run a job by hand at any time.
 */
import { writeFileSync } from "node:fs";
import { JobClient } from "./api";
import { readConfig } from "./config";
import { Logger, Scheduler } from "./scheduler";

/** One JSON object per line, so `docker compose logs worker` is easy to search. */
const logger: Logger = {
  info: (msg, data) => console.log(JSON.stringify({ t: new Date().toISOString(), level: "info", msg, ...data })),
  error: (msg, data) => console.error(JSON.stringify({ t: new Date().toISOString(), level: "error", msg, ...data })),
};

function main() {
  const config = readConfig();
  const client = new JobClient({ apiUrl: config.apiUrl, token: config.token });

  const scheduler = new Scheduler(
    [
      { name: "document-expiry-alerts", schedule: config.schedules.documentExpiryAlerts, run: () => client.run("document-expiry-alerts") },
      { name: "pdc-reminders", schedule: config.schedules.pdcReminders, run: () => client.run("pdc-reminders") },
    ],
    {
      logger,
      runOnStart: config.runOnStart,
      heartbeat: () => {
        try {
          writeFileSync(config.heartbeatFile, new Date().toISOString());
        } catch (e) {
          logger.error("could not write the heartbeat file", { file: config.heartbeatFile, error: (e as Error).message });
        }
      },
    },
  );

  // `node dist/main.js run <job>` runs one job now and exits (handy for testing on the server).
  const [cmd, jobName] = process.argv.slice(2);
  if (cmd === "run") {
    scheduler.runNow(jobName).then((r) => process.exit(r === "ok" ? 0 : 1));
    return;
  }

  logger.info("worker starting", { apiUrl: config.apiUrl });
  scheduler.start();

  const shutdown = (signal: string) => {
    logger.info("worker stopping", { signal });
    scheduler.stop();
    // Let a running job finish (up to 30 s) before exiting.
    const deadline = Date.now() + 30_000;
    const wait = setInterval(() => {
      if (!scheduler.busy || Date.now() > deadline) {
        clearInterval(wait);
        process.exit(0);
      }
    }, 250);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

try {
  main();
} catch (e) {
  logger.error((e as Error).message);
  process.exit(1);
}
