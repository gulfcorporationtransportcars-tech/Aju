import { defineConfig, devices } from "@playwright/test";

const API_PORT = 4100;
const ADMIN_PORT = 3101;
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/luxora_e2e";

/**
 * Browser tests against the real thing: the built API on a test database and the built
 * admin app. Run `pnpm e2e` (it prepares the database first).
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1, // one shared database
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${ADMIN_PORT}`, trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "desktop", testMatch: /.*\.spec\.ts/, dependencies: ["setup"], use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: "node ../api/dist/main.js",
      url: `http://localhost:${API_PORT}/api/v1/health`,
      env: { DATABASE_URL, PORT: String(API_PORT), JWT_ACCESS_SECRET: "e2e-only-secret-not-for-production-0123456789", NODE_ENV: "test" },
      reuseExistingServer: !!process.env.E2E_REUSE, // set E2E_REUSE=1 to test against servers you already started
      timeout: 60_000,
    },
    {
      command: `npx next start -p ${ADMIN_PORT}`,
      url: `http://localhost:${ADMIN_PORT}/en/login`,
      env: { API_URL: `http://localhost:${API_PORT}`, ADMIN_INTERNAL_URL: `http://localhost:${ADMIN_PORT}` },
      reuseExistingServer: !!process.env.E2E_REUSE, // set E2E_REUSE=1 to test against servers you already started
      timeout: 60_000,
    },
  ],
});
