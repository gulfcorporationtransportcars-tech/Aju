/**
 * End-to-end tests (Playwright, Chromium only) against the Vite dev server.
 *
 *   npx playwright test --trace off
 *   E2E_PORT=4321 npx playwright test e2e/logistics.spec.ts --trace off   (a private server for this run)
 *
 * `e2e/server.spec.ts` also builds the app and starts the office server (`server/server.cjs`) on its own port,
 * `SERVER_E2E_PORT` (default 8111), with a temporary data folder.
 *
 * The dev server is started on port 4317 with its own dependency cache, or
 * reused when one is already listening there. `@playwright/test` is pinned to
 * the version whose Chromium build is preinstalled; if Playwright cannot find
 * the browser, point it at the executable with `PW_CHROMIUM_PATH` (see the
 * note at the top of `e2e/gateway.spec.ts`).
 */
import { defineConfig, devices } from '@playwright/test';

// Several people (or agents) can run suites side by side: give each run its own port with E2E_PORT.
const PORT = Number(process.env.E2E_PORT ?? 4317);
const chromiumPath = process.env.PW_CHROMIUM_PATH;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  // A test signs in several times at most; the first page of a cold dev server is the slow part.
  timeout: 45_000,
  expect: { timeout: 8_000 },
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
    colorScheme: 'light',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
      },
    },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    env: { VITE_CACHE_DIR: PORT === 4317 ? 'node_modules/.vite-e2e' : `node_modules/.vite-e2e-${PORT}`, DARWAS_NO_HMR: '1' },
    reuseExistingServer: true,
    timeout: 120_000,
    // Let Vite close down by itself: it then removes its dev-process lock, so a run started right after this one can start its own server.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
});
