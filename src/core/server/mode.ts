/**
 * Server mode: the page was served by the office server (`server/server.cjs`), which puts
 * `<meta name="darwas-server" content="1">` into index.html (with `data-demo="1"` on the demo server). Read
 * synchronously, so the choice is made before anything else runs and never waits on the network. The dev server,
 * Vitest and Playwright's dev runs have no such tag: they stay in device mode (IndexedDB in this browser) exactly as
 * before.
 */

let cached: boolean | null = null;
let cachedDemo: boolean | null = null;

function marker(): Element | null {
  return typeof document === 'undefined' ? null : document.querySelector('meta[name="darwas-server"]');
}

export function isServerMode(): boolean {
  if (cached !== null) return cached;
  cached = marker() !== null;
  return cached;
}

/** Served by the demo server (`node server.cjs --demo`, Start-Demo.bat): sample data, demo sign-ins, DEMO label. */
export function isDemoServer(): boolean {
  if (cachedDemo !== null) return cachedDemo;
  cachedDemo = isServerMode() && marker()?.getAttribute('data-demo') === '1';
  return cachedDemo;
}

/** Tests only: pretend the page was (or was not) served by the office server (and whether it is the demo one). */
export function setServerModeForTests(value: boolean | null, demo: boolean | null = null): void {
  cached = value;
  cachedDemo = value === null ? null : (demo ?? false);
}
