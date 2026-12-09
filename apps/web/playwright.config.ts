import { defineConfig, devices } from "@playwright/test";

// Own ports and database, so these tests can run next to the staff panel's (4100 / 3101 / luxora_e2e)
const API_PORT = 4200;
const WEB_PORT = 3200;
const DATABASE_URL = process.env.E2E_WEB_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/luxora_e2e_web";

/**
 * Browser tests against the real thing: the built API on a test database and the built web
 * app. Run `pnpm e2e:web` (it prepares the database first; `pnpm build` must have run).
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1, // one shared database
  reporter: [["list"]],
  timeout: 60_000,
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "setup", testMatch: /data\.setup\.ts/ },
    { name: "desktop", testMatch: /.*\.spec\.ts/, dependencies: ["setup"], use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: "node ../api/dist/main.js",
      url: `http://localhost:${API_PORT}/api/v1/health`,
      env: { DATABASE_URL, PORT: String(API_PORT), JWT_ACCESS_SECRET: "e2e-only-secret-not-for-production-0123456789", NODE_ENV: "test", PAYMENT_PROVIDER: "mock" },
      reuseExistingServer: !!process.env.E2E_REUSE, // set E2E_REUSE=1 to test against servers you already started
      timeout: 60_000,
    },
    {
      command: `npx next start -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}/en`,
      env: { API_URL: `http://localhost:${API_PORT}`, SITE_URL: `http://localhost:${WEB_PORT}`, ADMIN_URL: "http://localhost:3101", PUBLIC_CACHE_SECONDS: "0" },
      reuseExistingServer: !!process.env.E2E_REUSE,
      timeout: 90_000,
    },
  ],
});
