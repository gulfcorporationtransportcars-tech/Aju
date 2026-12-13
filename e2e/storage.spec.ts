/**
 * Device storage — end to end: where the platform keeps its data in a real
 * browser, and that it keeps it.
 *
 *   E2E_PORT=5446 npx playwright test e2e/storage.spec.ts --trace off
 *
 * Stores of record (the sector stores, the ledger, the audit trail) live in
 * the device database (IndexedDB `darwas`, object store `kv`) behind a
 * synchronous in-memory facade; only `settings`, `auth`, `numbering` and the
 * sign-in module's own small keys stay in `localStorage`
 * (`src/core/lib/deviceStore.ts`, docs/ARCHITECTURE.md §3.6). These tests pin
 * that down: placement, reload, two windows, durability on close, the
 * `localStorage` fallback, the demo reset and the move of legacy data.
 *
 * Every test starts from an empty device (a fresh browser context). Real
 * screens are driven where that is simple and stable — sign-in, the sector
 * switcher, the account menu's reset, the navigation rail, the group audit
 * log. The rest goes through the app's own modules, loaded in the page from
 * the dev server (`/src/...`: the same module instances the app uses), and
 * through the dev-only inspector `window.__darwasDeviceStore`. What is on
 * disk is read with plain IndexedDB calls — from `/favicon.svg` where the
 * app must not run first.
 *
 * Waits poll by interval (`{ polling: 100 }`), never by animation frame: a
 * page that is not in front gets no animation frames.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { expectInWorkspace, loginUrl, OWNER, readSession, setLang, signIn, type Slug } from './helpers';

const KEY = (name: string): string => `darwas:v1:${name}`;
/** Stores of record that the group portal loads, and which must live in the device database. */
const DATABASE_STORES = ['ledger', 'audit', 'logistics', 'construction', 'restaurant'].map(KEY);
/** All that may stay in `localStorage`: the three small stores and the sign-in module's own small keys. */
const LOCAL_STORES = ['settings', 'auth', 'numbering', 'last-session', 'signed-out', 'auth-throttle'].map(KEY);
/** The device store's bookkeeping in `localStorage`: revision stamps, hand-over copies (for seconds), tick markers. */
const isBookkeeping = (key: string): boolean => /^darwas:v1:(rev|live|tick):/.test(key) || key === KEY('reset-pending');
const POLL = { polling: 100, timeout: 15_000 } as const;

/* --------------------------------- helpers -------------------------------- */

async function ownerSignsIn(page: Page, slug: Slug = 'group'): Promise<void> {
  await setLang(page, 'en');
  await signIn(page, slug, OWNER.employeeId, OWNER.password);
}

/** A page of the app opened in this browser context; the window starts with the device's latest sign-in. */
async function openWindow(page: Page, path: string, slug: Slug = 'group'): Promise<Page> {
  await page.goto(path);
  await expectInWorkspace(page, slug);
  return page;
}

interface Inspection {
  backend: string;
  /** A fingerprint (hash and length) of every saved key, wherever it lives. */
  fingerprints: Record<string, string>;
  ledgerIds: string[];
  auditHashes: string[];
  counters: Record<string, number>;
}

/** What the window holds, through the dev inspector, once its queued writes are saved. */
function inspect(page: Page): Promise<Inspection> {
  return page.evaluate(async () => {
    const dev = window.__darwasDeviceStore!;
    await dev.flush();
    const state = (name: string) => {
      const raw = dev.get(name);
      return raw ? JSON.parse(raw).state : null;
    };
    const fingerprint = (text: string) => {
      let hash = 2166136261;
      for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
      return `${(hash >>> 0).toString(36)}:${text.length}`;
    };
    return {
      backend: String(dev.backend),
      fingerprints: Object.fromEntries(dev.keys().map((key) => [key, fingerprint(dev.get(key) ?? '')])),
      ledgerIds: ((state('ledger')?.entries ?? []) as Array<{ id: string }>).map((entry) => entry.id),
      auditHashes: ((state('audit')?.entries ?? []) as Array<{ hash: string }>).map((entry) => entry.hash),
      counters: (state('numbering')?.counters ?? {}) as Record<string, number>,
    };
  });
}

interface OnDisk {
  /** Characters per key, revision rows and cold keys included. */
  sizes: Record<string, number>;
  /** For each needle, the keys whose value contains it. */
  containing: Record<string, string[]>;
  /** The values of the keys asked for (absent: not on disk). */
  values: Record<string, string>;
}

/**
 * What the device database holds, read with plain IndexedDB calls (not
 * through the app). `null` when the page has no IndexedDB. Only call it once
 * the app has created the database. `read` names keys whose whole value is
 * wanted.
 */
function onDisk(page: Page, needles: string[] = [], read: string[] = []): Promise<OnDisk | null> {
  return page.evaluate(
    ({ needles, read }) =>
      new Promise<OnDisk | null>((resolve, reject) => {
        if (typeof indexedDB === 'undefined' || !indexedDB) {
          resolve(null);
          return;
        }
        const open = indexedDB.open('darwas');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const result: OnDisk = { sizes: {}, containing: Object.fromEntries(needles.map((needle) => [needle, [] as string[]])), values: {} };
          if (!db.objectStoreNames.contains('kv')) {
            db.close();
            resolve(result);
            return;
          }
          const tx = db.transaction('kv', 'readonly');
          const keys = tx.objectStore('kv').getAllKeys();
          const values = tx.objectStore('kv').getAll();
          tx.oncomplete = () => {
            db.close();
            keys.result.forEach((key, i) => {
              const value = String(values.result[i]);
              result.sizes[String(key)] = value.length;
              for (const needle of needles) if (value.includes(needle)) result.containing[needle]!.push(String(key));
              if (read.includes(String(key))) result.values[String(key)] = value;
            });
            resolve(result);
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    { needles, read },
  );
}

/**
 * Read the disk from a page of the same origin on which the app does not run
 * (the favicon): nothing can be taken over from a hand-over copy or saved
 * again on the way.
 */
async function onDiskWithoutTheApp(context: BrowserContext, needles: string[] = [], read: string[] = []): Promise<OnDisk> {
  const probe = await context.newPage();
  await probe.goto('/favicon.svg');
  const disk = await onDisk(probe, needles, read);
  await probe.close();
  return disk!;
}

/** `darwas:` keys in `localStorage`, bookkeeping left out. */
const localStores = (page: Page): Promise<string[]> =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('darwas:'))).then((keys) => keys.filter((key) => !isBookkeeping(key)).sort());

/** Issue the next document number of a prefix, as a screen does. */
const nextNumber = (page: Page, prefix: string): Promise<string> =>
  page.evaluate(async (prefix) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const numbering = await load('/src/core/numbering.ts');
    return numbering.nextDocNumber(prefix) as string;
  }, prefix);

/**
 * What a construction counter sale writes in one action (one tick): a ledger
 * posting and an audit entry — the calls the sector's store action makes.
 */
const counterSale = (page: Page, ref: string): Promise<void> =>
  page.evaluate(async (ref) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [ledger, trail] = await Promise.all([load('/src/core/ledger/index.ts'), load('/src/core/audit/index.ts')]);
    ledger.postLedger({
      sector: 'construction',
      category: 'MATERIAL_SALES',
      amount: 12_500,
      vat: 625,
      ref,
      refType: 'counter_sale',
      memo_en: 'Counter sale (storage test)',
      memo_ar: 'بيع مباشر (اختبار التخزين)',
    });
    trail.audit({ action: 'post', entity: 'sales_invoice', entityId: ref, summary: { en: `Counter sale ${ref}`, ar: `بيع مباشر ${ref}` } });
  }, ref);

interface Holding {
  /** Per ref: how many ledger postings / audit entries this window's stores hold. */
  ledger: number[];
  audit: number[];
  ledgerCount: number;
  auditCount: number;
  chainValid: boolean;
}

/** What this window's stores (the app's in-memory state) hold of some refs. */
const holding = (page: Page, refs: string[]): Promise<Holding> =>
  page.evaluate(async (refs) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [ledger, trail] = await Promise.all([load('/src/core/ledger/index.ts'), load('/src/core/audit/index.ts')]);
    const postings = ledger.useLedger.getState().entries as Array<{ ref?: string }>;
    const entries = trail.useAudit.getState().entries as Array<{ entityId?: string }>;
    return {
      ledger: refs.map((ref) => postings.filter((entry) => entry.ref === ref).length),
      audit: refs.map((ref) => entries.filter((entry) => entry.entityId === ref).length),
      ledgerCount: postings.length,
      auditCount: entries.length,
      chainValid: Boolean(trail.verifyAuditChain().valid),
    };
  }, refs);

/**
 * Wait until this window's stores hold every ref exactly once (a change from another window arrives by itself).
 * Polled from the test, not with `waitForFunction`: the check imports modules, and `waitForFunction` takes the
 * promise an async check returns as a truthy answer and stops waiting at once.
 */
async function waitUntilHolding(page: Page, refs: string[]): Promise<void> {
  await expect
    .poll(
      async () => {
        const held = await holding(page, refs);
        return { ledger: held.ledger, audit: held.audit };
      },
      { intervals: [POLL.polling], timeout: POLL.timeout, message: `every ref held exactly once by ${page.url()}` },
    )
    .toEqual({ ledger: refs.map(() => 1), audit: refs.map(() => 1) });
}

/** Tag the document a page shows, to tell later whether it was reloaded. */
const tagDocument = (page: Page): Promise<string> =>
  page.evaluate(() => ((window as unknown as { __e2eDocument?: string }).__e2eDocument = Math.random().toString(36).slice(2)));
const documentTag = (page: Page): Promise<string | null> => page.evaluate(() => (window as unknown as { __e2eDocument?: string }).__e2eDocument ?? null);

/** The number the group audit log says it shows ("153 entries"). */
async function waitForAuditCount(page: Page, count: number): Promise<void> {
  await page.waitForFunction(
    (count) => {
      const text = document.querySelector('[data-testid="audit-count"]')?.textContent ?? '';
      const match = text.replace(/,/g, '').match(/\d+/);
      return match !== null && Number(match[0]) === count;
    },
    count,
    POLL,
  );
}

/** Takes IndexedDB away from every page of the context, before any script of the page runs. */
function removeIndexedDb(): void {
  try {
    delete (window as { indexedDB?: IDBFactory }).indexedDB;
  } catch {
    /* not configurable */
  }
  if (window.indexedDB) Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
}

/** Every `darwas:` key in `localStorage`, with its value. */
const localImage = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((key) => key.startsWith('darwas:')).map((key) => [key, localStorage.getItem(key) ?? ''])));

const sequenceOf = (number: string): number => Number(number.split('-').pop());

/* ---------------------------------- tests --------------------------------- */

test.describe('device storage', () => {
  test('a fresh device keeps the stores of record in IndexedDB and only the small ones in localStorage; a reload re-seeds nothing', async ({ page }) => {
    await ownerSignsIn(page);
    const first = await inspect(page);
    expect(first.backend).toBe('indexeddb');

    const disk = (await onDisk(page))!;
    for (const key of DATABASE_STORES) expect(disk.sizes[key], `${key} in the database`).toBeGreaterThan(1000);
    for (const key of LOCAL_STORES) expect(disk.sizes[key], `${key} not in the database`).toBeUndefined();

    // Hand-over copies (`live:`) are short-lived: gone a few seconds after the writes are saved.
    await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.startsWith('darwas:v1:live:')), undefined, POLL);
    const local = await localStores(page);
    expect(local).toEqual(expect.arrayContaining([KEY('settings'), KEY('auth'), KEY('numbering')]));
    for (const key of local) expect(LOCAL_STORES, `${key} may stay in localStorage`).toContain(key);
    const localChars = await page.evaluate(() => Object.entries(localStorage).reduce((n, [key, value]) => n + key.length + value.length, 0));
    const databaseChars = DATABASE_STORES.reduce((n, key) => n + disk.sizes[key]!, 0);
    expect(localChars).toBeLessThan(databaseChars / 20);

    // A document number issued before the reload is followed by the next one after it.
    const before = await nextNumber(page, 'E2E');
    const saved = await inspect(page);
    await page.reload();
    await expectInWorkspace(page, 'group');
    const after = await inspect(page);
    expect(after.backend).toBe('indexeddb');
    for (const key of DATABASE_STORES) expect(after.fingerprints[key], `${key} unchanged by the reload`).toBe(saved.fingerprints[key]);
    expect(after.ledgerIds.length).toBe(saved.ledgerIds.length);
    expect(after.ledgerIds).toEqual(saved.ledgerIds);
    expect(after.auditHashes).toEqual(saved.auditHashes);
    expect(sequenceOf(await nextNumber(page, 'E2E'))).toBe(sequenceOf(before) + 1);
  });

  test('two windows: a change made in one appears in the other without a reload', async ({ page, context }) => {
    const a = page;
    await ownerSignsIn(a);
    const b = await openWindow(await context.newPage(), '/group/audit');
    const bDocument = await tagDocument(b);

    // A screen action in window A (the sector switcher writes an audit entry) reaches B's audit log.
    await a.bringToFront();
    await a.getByTestId('sector-switcher').click();
    await a.getByTestId('switch-to-logistics').click();
    await expectInWorkspace(a, 'logistics');
    const written = await inspect(a);
    await waitForAuditCount(b, written.auditHashes.length);
    const seenInB = await inspect(b);
    expect(seenInB.auditHashes).toEqual(written.auditHashes);
    expect(await documentTag(b)).toBe(bDocument);

    // The other way: a counter sale saved in window B (ledger and audit trail in one action) reaches A's audit log.
    await a.goto('/group/audit');
    await expectInWorkspace(a, 'group');
    const aDocument = await tagDocument(a);
    const ref = 'E2E-SYNC-00001';
    const auditBefore = (await inspect(a)).auditHashes.length;
    await counterSale(b, ref);
    await waitForAuditCount(a, auditBefore + 1);
    await waitUntilHolding(a, [ref]);
    const inA = await holding(a, [ref]);
    const inB = await holding(b, [ref]);
    expect(inA).toEqual(inB);
    expect(inA.chainValid).toBe(true);
    expect(await documentTag(a)).toBe(aDocument);
    expect(await documentTag(b)).toBe(bDocument);
  });

  test('two windows writing back to back lose nothing, and document numbers never collide', async ({ page, context }) => {
    const a = page;
    await ownerSignsIn(a);
    const b = await openWindow(await context.newPage(), '/group');

    // Each step starts the instant the previous one returned: no wait for a save or a broadcast in between.
    const refs: string[] = [];
    for (let round = 0; round < 10; round++) {
      const [first, second] = round % 2 === 0 ? [a, b] : [b, a];
      for (const [i, win] of [first, second].entries()) {
        const ref = `E2E-RACE-${round}-${i}`;
        refs.push(ref);
        await counterSale(win, ref);
      }
    }
    const issued: string[] = [];
    for (let round = 0; round < 10; round++) for (const win of [a, b]) issued.push(await nextNumber(win, 'E2E'));
    expect(new Set(issued).size).toBe(20);
    expect(issued.map(sequenceOf)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    for (const win of [a, b]) await waitUntilHolding(win, refs);
    const [inA, inB] = [await holding(a, refs), await holding(b, refs)];
    expect(inA.ledger).toEqual(refs.map(() => 1));
    expect(inA.audit).toEqual(refs.map(() => 1));
    expect(inB).toEqual(inA);
    expect(inA.chainValid).toBe(true);

    await inspect(a);
    await inspect(b);
    const disk = await onDiskWithoutTheApp(context, refs);
    for (const ref of refs) expect(disk.containing[ref]!.sort(), `${ref} saved`).toEqual([KEY('audit'), KEY('ledger')]);
    // Both windows hold what the database holds.
    expect((await inspect(a)).fingerprints[KEY('ledger')]).toBe((await inspect(b)).fingerprints[KEY('ledger')]);
  });

  /*
   * A page that goes away right after a write saves it as it goes: on `pagehide` the device store puts what it has
   * not saved and commits it in that same task (a save that first reads the stored revision would need another task,
   * which a closing page does not get). So the write is on disk the moment the page is gone — read from a page where
   * the app does not run (the favicon), before any window of the app opens again: nothing can be taken over from a
   * hand-over copy and saved on the way. Then it is there on reopening, too.
   */
  test('durability: a write followed at once by closing the page is on disk before the app opens again', async ({ page, context }) => {
    await ownerSignsIn(page);
    await inspect(page); // the first-run seeding is saved

    /**
     * The keys holding `needle` on disk include `keys` — read where the app does not run, before any window of it
     * opens again. Polled only while the browser finishes a commit it has been handed: nothing else can write.
     */
    const expectOnDisk = (needle: string, keys: string[], read: () => Promise<OnDisk>) =>
      expect
        .poll(async () => (await read()).containing[needle]!.filter((key) => keys.includes(key)).sort(), {
          intervals: [100],
          timeout: 5_000,
          message: `${needle} on disk before any window of the app opened again`,
        })
        .toEqual([...keys].sort());
    const sale = [KEY('audit'), KEY('ledger')];

    // 1. Written, then the window is closed straight away: nothing awaited in between.
    const closed = 'E2E-CLOSED-00001';
    await counterSale(page, closed);
    await page.close();
    await expectOnDisk(closed, sale, () => onDiskWithoutTheApp(context, [closed]));
    const second = await openWindow(await context.newPage(), '/group');
    expect(await holding(second, [closed])).toMatchObject({ ledger: [1], audit: [1], chainValid: true });

    // 2. Written in the same task that leaves the page; the page it lands on (the favicon) does not run the app.
    const left = 'E2E-LEFT-00001';
    await second
      .evaluate(async (ref) => {
        const load = (path: string) => import(/* @vite-ignore */ path);
        const [ledger, trail] = await Promise.all([load('/src/core/ledger/index.ts'), load('/src/core/audit/index.ts')]);
        ledger.postLedger({ sector: 'logistics', category: 'FUEL', amount: 4_200, ref, refType: 'fuel_slip' });
        trail.audit({ action: 'post', entity: 'fuel_slip', entityId: ref, summary: { en: `Fuel slip ${ref}`, ar: `قسيمة وقود ${ref}` } });
        location.href = '/favicon.svg';
      }, left)
      .catch(() => {}); // the navigation may tear the evaluation down before it answers
    await second.waitForURL('**/favicon.svg');
    await expectOnDisk(left, sale, async () => (await onDisk(second, [left]))!);
    await openWindow(second, '/group');
    expect(await holding(second, [closed, left])).toMatchObject({ ledger: [1, 1], audit: [1, 1], chainValid: true });

    // 3. A real control: collapse the navigation rail, and close the window at once.
    const toggle = second.getByTestId('rail-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await second.close();
    const collapsed = '"collapsed":true';
    await expectOnDisk(collapsed, [KEY('ui-rail')], () => onDiskWithoutTheApp(context, [collapsed]));
    const third = await openWindow(await context.newPage(), '/group');
    await expect(third.getByTestId('rail-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(await holding(third, [closed, left])).toMatchObject({ ledger: [1, 1], audit: [1, 1], chainValid: true });

    // And it stays: after the app has run again, all of it is still in the database.
    await inspect(third);
    const disk = await onDiskWithoutTheApp(context, [closed, left, collapsed]);
    expect(disk.containing[closed]!.sort()).toEqual(sale);
    expect(disk.containing[left]!.sort()).toEqual(sale);
    expect(disk.containing[collapsed]).toContain(KEY('ui-rail'));
  });

  test('fallback: without IndexedDB the app boots and keeps everything in localStorage', async ({ page }) => {
    await page.context().addInitScript(removeIndexedDb);
    await ownerSignsIn(page);
    expect(await page.evaluate(() => typeof window.indexedDB)).toBe('undefined');
    const first = await inspect(page);
    expect(first.backend).toBe('localStorage');
    const local = await page.evaluate(() => Object.keys(localStorage));
    expect(local).toEqual(expect.arrayContaining(DATABASE_STORES));
    // None of the database bookkeeping is written on the fallback.
    expect(local.filter(isBookkeeping)).toEqual([]);

    const ref = 'E2E-FALLBACK-00001';
    await counterSale(page, ref);
    const saved = await inspect(page);
    await page.reload();
    await expectInWorkspace(page, 'group');
    const after = await inspect(page);
    expect(after.backend).toBe('localStorage');
    for (const key of DATABASE_STORES) expect(after.fingerprints[key], `${key} unchanged by the reload`).toBe(saved.fingerprints[key]);
    expect(await holding(page, [ref])).toMatchObject({ ledger: [1], audit: [1], chainValid: true });
  });

  test('"Reset demo data" in one window wipes the device; the other window restarts signed out', async ({ page, context }) => {
    const a = page;
    await ownerSignsIn(a);
    const marker = 'E2E-RESET-00001';
    await counterSale(a, marker);
    await a.evaluate(async () => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      const device = await load('/src/core/lib/deviceStore.ts');
      await device.putCold('audit-99', 'an archived segment that must not survive the reset');
    });
    const before = await inspect(a);
    expect((await onDisk(a, [marker]))!.containing[marker]!.sort()).toEqual([KEY('audit'), KEY('ledger')]);

    const b = await openWindow(await context.newPage(), '/group');
    const bDocument = await tagDocument(b);
    expect(bDocument).toBeTruthy();

    await a.bringToFront();
    await a.getByTestId('user-menu').click();
    await a.getByTestId('user-menu-reset-demo').click();
    await a.locator('[role="dialog"], [role="alertdialog"]').getByRole('button', { name: 'Reset demo data', exact: true }).click();
    await a.waitForURL((url) => url.pathname === '/');

    // The other window started again, signed out.
    await expect(b).toHaveURL(loginUrl('group'));
    expect(await documentTag(b)).toBeNull();
    expect(await readSession(b)).toBeNull();

    // Nothing of the old data is left: not the sale, not the archive, not the sign-in.
    await a.waitForFunction(() => Boolean(window.__darwasDeviceStore), undefined, POLL);
    const disk = (await onDisk(a, [marker]))!;
    expect(disk.containing[marker]).toEqual([]);
    expect(Object.keys(disk.sizes).filter((key) => key.startsWith('darwas:v1:archive:'))).toEqual([]);
    expect(await a.evaluate(() => window.__darwasDeviceStore!.listColdKeys())).toEqual([]);
    expect(await a.evaluate(() => localStorage.getItem('darwas:v1:last-session'))).toBeNull();
    expect(await a.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('darwas:')))).toEqual([]);

    // Signing in again finds freshly seeded demo data.
    await signIn(a, 'group', OWNER.employeeId, OWNER.password);
    const fresh = await inspect(a);
    expect(fresh.backend).toBe('indexeddb');
    expect(fresh.ledgerIds.length).toBeGreaterThan(100);
    expect(fresh.ledgerIds[0]).not.toBe(before.ledgerIds[0]);
    expect(await holding(a, [marker])).toMatchObject({ ledger: [0], audit: [0], chainValid: true });
  });

  test('legacy data: stores an earlier version left in localStorage move into the database, intact', async ({ page, browser }) => {
    const image = await legacyDevice(browser);
    for (const key of DATABASE_STORES) expect(image[key], `${key} in the legacy localStorage`).toBeTruthy();
    const legacy = (key: string) => JSON.parse(image[key]!).state;

    await page.context().addInitScript((image) => {
      // Before the first load only: the device as the earlier version left it.
      if (sessionStorage.getItem('e2e:legacy-written')) return;
      sessionStorage.setItem('e2e:legacy-written', '1');
      for (const [key, value] of Object.entries(image)) localStorage.setItem(key, value);
    }, image);
    await openWindow(page, '/group');

    const moved = await inspect(page);
    expect(moved.backend).toBe('indexeddb');
    expect(moved.ledgerIds).toEqual((legacy(KEY('ledger')).entries as Array<{ id: string }>).map((entry) => entry.id));
    expect(moved.auditHashes.slice(0, legacy(KEY('audit')).entries.length)).toEqual((legacy(KEY('audit')).entries as Array<{ hash: string }>).map((entry) => entry.hash));
    expect(moved.counters).toEqual(legacy(KEY('numbering')).counters);
    expect(await holding(page, [LEGACY_REF])).toMatchObject({ ledger: [1], audit: [1], chainValid: true });

    // In the database now (on disk, not only in this window's memory), the sector stores exactly as they were; and
    // gone from localStorage.
    const sectorStores = ['logistics', 'construction', 'restaurant'].map(KEY);
    const disk = (await onDisk(page, [LEGACY_REF], [KEY('ledger'), ...sectorStores]))!;
    expect(disk.containing[LEGACY_REF]!.sort()).toEqual([KEY('audit'), KEY('ledger')]);
    for (const key of DATABASE_STORES) expect(disk.sizes[key], `${key} in the database`).toBeGreaterThan(1000);
    expect((JSON.parse(disk.values[KEY('ledger')]!).state.entries as Array<{ id: string }>).map((entry) => entry.id), 'ledger on disk').toEqual(moved.ledgerIds);
    for (const key of sectorStores) {
      expect(disk.values[key] === image[key], `${key} intact on disk`).toBe(true);
      expect(await page.evaluate((key) => window.__darwasDeviceStore!.get(key), key) === image[key], `${key} intact in memory`).toBe(true);
    }
    const local = await localStores(page);
    for (const key of DATABASE_STORES) expect(local, `${key} left localStorage`).not.toContain(key);

    // And it stays that way after a reload.
    await page.reload();
    await expectInWorkspace(page, 'group');
    const reloaded = await inspect(page);
    for (const key of DATABASE_STORES) expect(reloaded.fingerprints[key], `${key} after the reload`).toBe(moved.fingerprints[key]);
  });
});

const LEGACY_REF = 'E2E-LEGACY-00001';

/**
 * A device as an earlier version left it: every store in `localStorage`. The
 * `localStorage` fallback writes exactly what that version wrote, so the
 * image is made by running the app without IndexedDB in a context of its own.
 */
async function legacyDevice(browser: Browser): Promise<Record<string, string>> {
  const context = await browser.newContext();
  try {
    await context.addInitScript(removeIndexedDb);
    const page = await context.newPage();
    await ownerSignsIn(page);
    await counterSale(page, LEGACY_REF);
    expect((await inspect(page)).backend).toBe('localStorage');
    return await localImage(page);
  } finally {
    await context.close();
  }
}

test.describe('device storage on a profile kept on disk', () => {
  test('the café keeps its day across reloads (data read back from the device database)', async ({ browserName, baseURL }) => {
    test.skip(browserName !== 'chromium', 'Chromium only');
    const { chromium } = await import('@playwright/test');
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'darwas-profile-'));
    const context = await chromium.launchPersistentContext(dir, { baseURL });
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto('/login/restaurants-cafe');
      const pinTab = page.getByTestId('login-tab-pin');
      if (await pinTab.count()) await pinTab.click();
      for (const digit of '1111') await page.getByTestId(`pin-key-${digit}`).click();
      await page.waitForURL(/restaurants-cafe/);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __darwasDeviceStore?: { backend: string } }).__darwasDeviceStore?.backend)).toBe('indexeddb');
      for (let round = 0; round < 3; round++) {
        // Everything is on disk before the reload, so the next load must read it back from the database.
        await page.evaluate(() => (window as unknown as { __darwasDeviceStore: { flush(): Promise<void> } }).__darwasDeviceStore.flush());
        await page.waitForTimeout(1500);
        await page.reload();
        await expect.poll(() => page.evaluate(() => (window as unknown as { __darwasDeviceStore?: { backend: string } }).__darwasDeviceStore?.backend)).toBe('indexeddb');
        await expect(page.getByText(/could not be read|تعذّرت قراءة/)).toHaveCount(0);
        await expect(page.getByTestId('storage-notice')).toHaveCount(0);
      }
    } finally {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
