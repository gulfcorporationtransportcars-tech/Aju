/**
 * Docker health check: healthy while the worker has written its heartbeat file in the last
 * 3 minutes (it writes it every minute). Exit code 0 = healthy, 1 = unhealthy.
 */
import { statSync } from "node:fs";

const file = process.env.HEARTBEAT_FILE ?? "/tmp/luxora-worker-heartbeat";
try {
  const age = Date.now() - statSync(file).mtimeMs;
  process.exit(age < 3 * 60_000 ? 0 : 1);
} catch {
  process.exit(1);
}
