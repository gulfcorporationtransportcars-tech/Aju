import { parseSchedule, Schedule } from "./schedule";

export interface WorkerConfig {
  apiUrl: string;
  token: string;
  runOnStart: boolean;
  heartbeatFile: string;
  schedules: { documentExpiryAlerts: Schedule; pdcReminders: Schedule };
}

/** Read and check the worker's settings. Throws a readable message on bad values. */
export function readConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const problems: string[] = [];
  const apiUrl = env.API_URL ?? "http://localhost:4000";
  if (!/^https?:\/\//.test(apiUrl)) problems.push("API_URL must start with http:// or https://");
  const token = env.WORKER_TOKEN ?? "";
  if (token.length < 32) problems.push("WORKER_TOKEN must be set to the same value as the API's WORKER_TOKEN (at least 32 characters)");

  const schedule = (name: string, fallback: string) => {
    try {
      return parseSchedule(env[name] || fallback);
    } catch (e) {
      problems.push(`${name}: ${(e as Error).message}`);
      return parseSchedule(fallback);
    }
  };
  const schedules = {
    documentExpiryAlerts: schedule("EXPIRY_ALERTS_AT", "07:00"),
    pdcReminders: schedule("PDC_REMINDERS_AT", "08:30"),
  };
  if (problems.length) throw new Error(`Invalid worker configuration:\n  ${problems.join("\n  ")}`);
  return {
    apiUrl,
    token,
    runOnStart: (env.RUN_ON_START ?? "true") !== "false",
    heartbeatFile: env.HEARTBEAT_FILE ?? "/tmp/luxora-worker-heartbeat",
    schedules,
  };
}
