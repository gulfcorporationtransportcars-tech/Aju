/**
 * Warms the dev server before the tests start: the first visit to each screen
 * makes Vite transform (and, on a fresh cache, pre-bundle) its modules, which
 * can take longer than a test should wait when several workers ask at once.
 * Best effort — if anything here fails, the tests still run and report it.
 */
import { chromium, type FullConfig } from '@playwright/test';

const ROUTES = ['/', '/login/logistics', '/login/restaurants-cafe', '/logistics', '/construction', '/restaurants-cafe', '/group'];

export default async function globalSetup(config: FullConfig): Promise<void> {
  const project = config.projects[0];
  const baseURL = project?.use.baseURL;
  if (!baseURL) return;
  const browser = await chromium.launch(project.use.launchOptions);
  try {
    const page = await browser.newPage();
    for (const route of ROUTES) {
      await page.goto(baseURL + route, { waitUntil: 'networkidle', timeout: 90_000 });
    }
  } catch (error) {
    console.warn(`Dev-server warm-up skipped: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
  } finally {
    await browser.close();
  }
}
