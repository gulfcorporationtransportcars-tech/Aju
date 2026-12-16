/** Shared helpers of the server tests: load the CommonJS server modules, make temporary data folders. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const load = createRequire(import.meta.url);

const made: string[] = [];

/** A fresh, empty folder (removed by {@link removeTempDirs}). */
export function tempDir(prefix = 'mm-server-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

export function removeTempDirs(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
}
