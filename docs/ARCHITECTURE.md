# Modern Mastiff LLC — Platform Architecture & Engineering Conventions

Bilingual (Arabic RTL / English LTR) multi-sector operations & ERP platform for
**درواس الحديثة ش م م | Modern Mastiff LLC** (C.R. 1248706, TIN 1367238).

This document is the contract for everyone (human or agent) writing code here.
Read it fully before touching the codebase.

## 1. Stack & commands

| Concern | Choice |
| --- | --- |
| UI | React 19 + TypeScript (strict) + Vite |
| Styling | Tailwind CSS v4 (tokens in `src/index.css`), logical (RTL-safe) utilities |
| Routing | `react-router-dom` v7 (declarative `<Routes>`), one lazy chunk per workspace |
| State / data layer | Zustand stores persisted through `core/lib/persist.ts` onto the device database (IndexedDB, behind a synchronous facade); small stores in `localStorage` |
| Icons | `lucide-react` |
| Charts | In-house SVG chart kit `src/core/charts` (no chart library) |
| Tests | Vitest + Testing Library (unit), Playwright (e2e in `e2e/`) |

```bash
npm run dev          # http://localhost:5173
npm run typecheck    # whole project
npx tsc --noEmit -p tsconfig.logistics.json     # core + one sector (also: construction, restaurant, group, core)
npm test             # vitest run
npm run build        # typecheck + production build
```

## 2. Directory layout & ownership

```
src/
  app/                 Router, landing page, login page, 404          (app shell)
  core/                Shared backbone — imported by every sector
    company.ts         Company + Oman regulatory profile, branches
    types.ts           Lang, Msg, Baisa, ISODate, SectorId, WorkspaceId, Result
    money.ts           Integer-baisa money engine, VAT, totals, allocation
    date.ts            Oman time (UTC+4), fiscal year, expiry, formatting
    settings.ts        Language, theme, VAT configuration (useSettings, useVat)
    sectors.ts         Workspace registry (names, slugs, paths, icons)
    numbering.ts       Document number sequences (nextDocNumber)
    i18n/              defineMessages, useI18n, useT, common vocabulary
    auth/              Users, roles, sign-in, PIN, RBAC, user administration
    ledger/            Group ledger: postings, P&L, VAT summary, baseline
    audit/             Immutable hash-chained audit trail
    lib/               persist, ids, sha256, hooks, csv
    ui/                UI kit (import everything from '@/core/ui')
    charts/            Chart kit (import from '@/core/charts')
    print/             A4 bilingual documents, 80mm thermal receipt, QR, amount in words
    layout/            WorkspaceShell (sidebar, top bar, guards, sector switcher)
  sectors/
    logistics/         S13  — Fleet, dispatch & freight
    construction/      S42 + S63 — Materials trading + contracting
    restaurant/        S28  — POS, KDS, recipes, analytics
  group/               Group Executive Portal (super-admin only)
```

**Dependency rule:** `core` never imports from `sectors` or `group`. A sector
never imports from another sector. `group` may import sector `data/` modules
(read-only) for consolidated reporting. Shared behaviour belongs in `core`.

Each sector module is laid out as:

```
src/sectors/<sector>/
  index.tsx            default export: the sector app (WorkspaceShell + nav + routes)
  data/
    types.ts           domain types
    ledger.ts          defineLedgerCategories(...) for this sector
    seed.ts            realistic bilingual Omani demo data (dates relative to today)
    store.ts           Zustand store(s) + every business action (the only writers)
    selectors.ts       pure derived-data functions (KPIs, aging, margins …)
    messages.ts        shared sector vocabulary (statuses, entity names)
    __tests__/         vitest unit tests for business rules
  pages/<module>/      screens, one folder per module, with local components
```

## 3. Non-negotiable rules

### 3.1 Money — Omani Rial, 3 decimals, integer baisa

- Every monetary value is an **integer number of baisa** (`Baisa`, 1 OMR = 1000).
  Never store or compute with floating-point rials.
- Write literals with `omr(12.5)` → `12500`. Parse user input with `parseOMR`.
- Display with `<Money value={baisa} />`, or `money()` / `amount()` from
  `useI18n()`. Output is always exactly 3 decimals (`OMR 1,234.500` /
  `1,234.500 ر.ع.`). Never call `toFixed` on money.
- Quantity × price: `lineTotal(unitPrice, qty)`. Percentages: `percentOf`.
  Splitting (bill split, cost allocation): `allocate` / `splitEvenly` — they
  never lose a baisa.
- VAT is configurable: read it with `useVat()` (components) or `getVatConfig()`
  (store actions). Never hard-code `0.05` or `5`. Build document totals with
  `computeTotals(lines, { vatEnabled, ratePct, discount, pricesIncludeVat })`.
- Tax invoices and receipts must show `COMPANY.cr` and `COMPANY.tin`.

### 3.2 Bilingual + RTL

- UI strings: `defineMessages({ key: { en, ar } })` beside the component, read
  with `const { tr } = useI18n()` → `tr(m.key, { n })`, or `const t = useT(m)`.
  Generic words come from `common` (`@/core/i18n/common`). No bare string
  literals in JSX for user-visible text — every string exists in both languages.
- Data fields are stored as `<field>_ar` / `<field>_en` pairs (`name_ar`,
  `name_en`, `description_ar` …). Read with `L(record)` / `L(record, 'description')`.
  Forms that create bilingual records collect both languages (`BilingualInput`).
- Layout must mirror automatically. Use **logical** Tailwind utilities only:
  `ms-* me-* ps-* pe-* start-* end-* text-start text-end border-s border-e rounded-s rounded-e`.
  Never `ml/mr/pl/pr/left/right/text-left/text-right`. Directional icons
  (arrows, chevrons) take the `rtl-flip` class.
- Numbers, money, document numbers, plates, phone numbers are wrapped in the
  `num` utility (LTR isolate + tabular figures) — `<Money>` does this already.
  Digits are Latin (0-9) in both languages.
- Arabic typography: never apply letter-spacing (`tracking-*`) or `uppercase`
  to text that can be Arabic; write real Arabic (، ؛ ؟), not transliteration.
- Seed data is authentically Omani and fully bilingual (people, companies,
  places, products).

### 3.3 Dates

- Calendar dates are `YYYY-MM-DD` Oman-local strings; instants are ISO UTC.
  Use `todayISO()`, `nowISO()`, `daysFromToday(n)`, `minutesFromNow(n)`,
  `daysUntil`, `expiryStatus`, `formatDaysLeft` from `@/core/date`. Format
  through `useI18n()` (`date`, `dateTime`, `time`, `month`). Never
  `toLocaleDateString()` and never `new Date().toISOString().slice(0, 10)`.
- Fiscal year = calendar year, closing 31/12 (`fiscalYearOf`, `fiscalYearRange`).
- Seed data dates are **relative to today** so alerts stay meaningful.

### 3.4 Shared accounting core (group ledger)

Every financial event posts to the group ledger so the Group Executive Portal
P&L always agrees with sector screens:

```ts
// data/ledger.ts
export const LEDGER = defineLedgerCategories('logistics', {
  FREIGHT: { kind: 'revenue', en: 'Freight revenue', ar: 'إيرادات الشحن' },
  FUEL:    { kind: 'direct_cost', en: 'Fuel', ar: 'الوقود' },
  SALARIES:{ kind: 'overhead', en: 'Salaries & wages', ar: 'الرواتب والأجور' },
});
// in a store action
postLedger({ sector: 'logistics', category: LEDGER.FREIGHT, amount: net, vat, ref: invoice.number, refType: 'freight_invoice' });
```

- `amount` is net of VAT and positive; `kind` (`revenue` / `direct_cost` /
  `overhead`) decides the P&L side. `vat` = output VAT on revenue, input VAT on costs.
- Revenue is recognised when the tax invoice / receipt is issued; costs when incurred.
- Corrections: `reverseLedgerByRef(ref)` (void / cancel) — never edit history.
- Volume: a sector that posts per receipt (the café) folds settled days into daily summaries with
  `compactLedger({ sector, refTypes, before })`. Every report total stays identical; the summaries carry
  `refType: 'daily_summary'`, `source: 'compaction'`. A document folded this way can no longer be reversed by
  reference, so only list `refTypes` whose corrections post mirror entries.
- Seed and baseline postings are attributed to `postedBy: 'system'`; live postings to the signed-in user.
- Seed: `seedLedgerOnce('<sector>-baseline', buildMonthlyBaseline({...}))` for
  past months + `seedLedgerOnce('<sector>-current', [...])` for the seeded
  documents of the current month. Financial KPIs on dashboards read the ledger
  (`profitAndLoss`, `monthlyProfitAndLoss`, `totalsByCategory`).

### 3.5 Audit trail

Every state-changing business action calls `audit({ action, entity, entityId, summary: { en, ar }, meta })`
(create / update / approve / reject / post / payment / status / void / discount / stock / shift …).
The trail is append-only and hash-chained; there is no edit or delete.
Past 4,000 live entries the oldest 800 move to an archive segment on the device (written before the live trail
lets go of them, so a crash loses nothing). `verifyAuditChain()` checks the live trail; `verifyAuditHistory()`
checks every segment and the live trail end to end, and the group portal's audit log can bring archived entries
back into view (`useAuditArchives`, `loadAuditArchive`).

### 3.6 Stores

- Zustand + `persist(…, persistConfig('<sector>-<name>', { version }))`. Stores hydrate synchronously: `main.tsx`
  opens the device store (`openDeviceStore()`) before the app is imported, so every store reads its saved state
  from memory at once. `settings`, `auth` and `numbering` live in `localStorage` (in server mode `numbering` is shared on the server, see 6.2); every other store lives in the
  device database (IndexedDB `darwas`), with writes of one tick saved in one transaction. Without IndexedDB the
  same API falls back to `localStorage`. A refused write is reported through `useStorageProblem()` and shown by the
  workspace shell. Store names must not start with `archive:`.
  Components never mutate state directly: all writes go through named store
  actions that validate, update state, post to the ledger and write the audit entry.
- Actions that can fail return `Result<T, ErrorCode>` (`ok(value)` / `err('code')`);
  the UI maps error codes to bilingual messages.
- Document numbers come from `nextDocNumber('WB')` (→ `WB-2026-00042`); after
  seeding call `ensureDocSequence(prefix, lastSeededSeq)`.
- Stores that must stay live between windows on the same device (POS ↔ KDS)
  call `syncAcrossTabs(store)`. Another window's change arrives within milliseconds; before every user action
  (pointer, key, submit) the device store also takes over any newer value another window has just written
  (`refreshFromOtherWindows()`), so two windows never act on stale state. A data layer with a single commit
  point may call it at the start of each transaction too. To do this the device store keeps tiny bookkeeping
  keys in `localStorage`: `darwas:v1:rev:<store>` (revision), `darwas:v1:live:<store>` (a hand-over copy for a few
  seconds after a write) and `darwas:v1:tick:*`.
- Two windows acting on the same store at the same instant: one action is taken back whole (never kept in
  part) and that window is told through `subscribeWriteConflicts`; the workspace shell shows the person a notice
  to repeat it.
- Testing in a browser: `localStorage.clear()` does not reset a device; use a fresh browser context or "Reset demo
  data". On the dev server `window.__darwasDeviceStore` reads the stores (`.get('ledger')`, `.keys()`, `.sizes()`,
  `await .flush()`).
- IDs: `uid('trip')`. Deterministic seed randomness: `seededTools(seed)`.

### 3.7 Access control

- Roles live in `core/auth/roles.ts`. Navigation items and routes declare
  `roles`; the shell enforces them. Inside pages use `useHasRole([...])` to
  hide or disable actions, and re-check inside the store action when it matters
  (approvals, voids, discounts). The super-admin passes every check.
- Manager overrides (POS discount / void) use `verifyManagerPin(workspace, pin)` inside the store action. The PIN pad
  of an approval dialog first awaits `checkManagerPin(workspace, pin)`: in device mode it settles at once (`local`) and
  the action checks the PIN as always; in server mode the office server checks it (and counts wrong PINs), and the
  action's synchronous `verifyManagerPin` then finds that approval (see 6.5). `network` means the server did not
  answer: say so (`common.serverNoAnswer`) and do not run the action.
- Sign-in and user administration screens call the asynchronous forms (`signIn`, `signInWithPin`, `adminCreateUser`,
  `adminUpdateUser`, `adminSetUserActive`, `adminResetPassword`, `adminSetUserPin`), which work in both modes, and show
  a pending state while they wait. The synchronous `login`, `createUser` … remain the device-mode implementation.

### 3.8 Design system

Quiet luxury: "Dark Obsidian Executive" is the default theme on a new device, "Warm Alabaster" the light one
(one-click toggle in every header; the choice is kept on the device). One signature accent, brushed champagne
gold, in every workspace.

- Colour comes only from tokens (`src/index.css`, `:root` = light, `.dark` = dark): surfaces
  `bg-canvas bg-surface bg-raised bg-sunken bg-field bg-glass bg-chip`, text `text-ink text-ink-2 text-ink-3`,
  hairlines `border-line border-line-strong`, accent `bg-accent text-accent-fg bg-accent-soft text-accent-ink
  hover:bg-accent-strong` (gold; `text-accent-ink` is the darker gold that reaches 4.5:1 as text on light
  surfaces), status `text-good bg-good-soft`, `text-warn bg-warn-soft`, `text-bad bg-bad-soft`,
  `text-info bg-info-soft`, brand `bg-brand text-brand-fg text-brass`. No hex colours and no Tailwind palette
  colours (`bg-blue-500`) in components.
- Departments: `[data-sector]` keeps the gold accent and sets a quiet identity marker, `text-sector
  bg-sector-soft` (muted teal, terracotta, rosewood, gold), used only for the department's icon chip.
- Dark mode works through the same tokens: do not write `dark:` variants for colours unless a token cannot
  express it.
- Status is never colour alone: always icon + label (use `Badge`, a pill with a dot or icon).
- Elevation: 1px hairlines and ultra-soft ambient shadows (`shadow-card` on panels and tiles, `shadow-raised`,
  `shadow-overlay` on overlays). No heavy drop shadows, thick outlines, neon or purple gradients. Radius by
  hierarchy: controls `rounded-md` (8px), panels `rounded-lg` (12px), overlays / POS tiles `rounded-xl`.
  Utilities: `glass` (frosted top bar: one blurred layer), `glass-cell` (sticky table headers and totals: a 94%
  veil of the surface, no blur, since a blur per cell costs a compositing layer each), `gold-fill` (primary button).
- Typography: `Inter Variable` for UI and body (line-height 1.55), `Plus Jakarta Sans Variable` for headings
  (`font-display`), IBM Plex Sans Arabic for Arabic in both, `JetBrains Mono Variable` for figures through
  `num` / `tabular` and `<Money>` (in Arabic they switch to `--font-figures-ar`: the mono face only for digits
  and Latin marks, so Arabic letters and the spaces between words are Plex, and no tracking), Reem Kufi (`font-brand`)
  for the Arabic wordmark only. All fonts are self-hosted (`@fontsource*`). Sentence case.
- `micro-label` (0.72rem, uppercase, tracked 0.12em) is the only sanctioned all-caps style: section eyebrows,
  table column headers (headers never take the figures face, even over number columns), stat-tile labels (every
  label up to 44 characters, so a row of tiles matches). Any element marked `lang="ar"` drops inherited tracking. In Arabic it turns itself off (no tracking, no uppercase); never
  write `uppercase` or `tracking-*` by hand on text that can be Arabic. No meta strings joined with middle
  dots, no arrow characters appended to button or link text.
- Motion only answers a user action (open, close, confirm): 220ms `ease-lux`
  (`cubic-bezier(0.16,1,0.3,1)`); everything respects `prefers-reduced-motion`.
- Desktop workspaces (logistics, construction, group) are dense (`text-sm` tables, 42px controls); POS and KDS
  are touch-first (targets ≥ 48px, `size="touch"` buttons) and must stay legible at 1024×768.
- Accessibility floor: every control has an accessible name, visible focus (gold focus ring), keyboard
  operability, labels tied to inputs, and 4.5:1 text contrast in both themes.
- Printing: wrap screen-only chrome in `no-print`; use the print kit for documents (A4 bilingual letterhead,
  80mm thermal receipt). Paper is the one sanctioned exception to the token and logical-utility rules:
  `src/core/print/print.css` pins its own light colours inside `.print-paper` and uses physical units and
  sides, and `.print-paper` keeps its own faces, so a document prints the same in either language and theme.
- Charts take their colours from `src/core/charts/charts.css` (a validated categorical palette for the
  obsidian and alabaster surfaces plus sequential and diverging ramps; `palette.test.ts` re-runs the
  validator), never from the status or accent tokens unless a series means a state.

### 3.9 Writing

Plain verbs, sentence case, active voice. A button says what it does
("Create waybill", "Record payment"), and the toast that follows uses the same
word ("Waybill created"). Errors say what went wrong and how to fix it. Empty
states invite the next action.

## 4. Sector module contract

A sector is one lazy-loaded entry file plus one folder per module. The entry
file owns the sidebar for the whole department and composes the route
manifests; a module owns its screens and nothing else.

```tsx
// src/sectors/logistics/index.tsx — owns navigation, composes modules
import { WorkspaceShell, type WorkspaceNavItem, type WorkspaceRoute } from '@/core/layout';
import '@/sectors/logistics/data';                      // seeds the store, ledger and audit trail
import { routes as tripRoutes, useTripsBadge } from './pages/trips/routes';
import { routes as fleetRoutes } from './pages/fleet/routes';

const nav: WorkspaceNavItem[] = [
  { to: '', label: m.dashboard, icon: LayoutDashboard },
  { to: 'trips', label: m.trips, icon: Route, section: m.operations,
    roles: ['logistics_manager', 'dispatcher'], badge: useTripsBadge },
];
const routes: WorkspaceRoute[] = [...tripRoutes, ...fleetRoutes];

export default function LogisticsApp() {
  return <WorkspaceShell workspace="logistics" nav={nav} routes={routes} homeByRole={{ dispatcher: 'trips' }} />;
}
```

```tsx
// src/sectors/logistics/pages/trips/routes.tsx — a module manifest
export const routes: WorkspaceRoute[] = [
  { path: 'trips', element: <TripsPage />, roles: ['logistics_manager', 'dispatcher'] },
  { path: 'trips/:id', element: <TripDetailPage />, roles: ['logistics_manager', 'dispatcher'] },
];
export function useTripsBadge(): number { /* live count for the sidebar */ }
```

- `nav` and `routes` are module-level constants. `section` groups sidebar
  items under a heading; `badge` is a hook the shell calls to show a live
  count; `roles` hides the item (and guards the route) for other roles; a
  route with `fullscreen: true` (POS, kitchen display) drops the sidebar.
- A user lands on `homeByRole[role]` when it is set and allowed, otherwise on
  the first navigation item their role can open.
- Modules never import from a sibling module. Link with
  `useWorkspace().path('trips/' + id)`.
- The shell provides: authentication guard, department guard, role guard per
  route (`AccessDenied` inside the shell), sidebar (with the system-status pill), frosted top bar (breadcrumb
  department › page, live Oman clock, language toggle, theme toggle, user menu), the super-admin "Switch sector /
  Group consolidated view" switcher, toast and overlay context, and
  `data-sector` accent theming. Pages render only their own content, starting
  with `<PageHeader>`.
- The Group Executive Portal imports every sector's `data` barrel so the
  consolidated ledger is complete before any department has been opened.

## 5. Production notes

The data layer is local-first (the device's browser database) so the platform runs with no
server and is ready to wrap as a desktop app. For an office with several computers it runs in **server mode**
(section 6): the same device-store facade on a server backend (`core/lib/serverBackend.ts`), with revisions,
department access and sessions enforced by `server/server.cjs`. Store actions stay the only writers.

## 6. Server mode (the office server)

One office PC runs `server/server.cjs` (Node 18+, built-ins only, no npm dependencies). Every other computer opens
`http://<server-ip>:8080` and works on the same data. Device mode (the dev server, Vitest, the Playwright suites
other than `e2e/server.spec.ts`) is unchanged.

### 6.1 Files

```
server/
  server.cjs            entry: CLI, listen on all interfaces, LAN URLs, lock file, signals, browser
  restore-backup.cjs    list backups and restore one (server stopped; current data copied aside first)
  lib/app.cjs           HTTP: static files + index.html marker, security headers, routes below, live events
  lib/store.cjs         in-memory map + fsync'd append-only journal + atomic snapshot
  lib/auth.cjs          users (scrypt), sessions, sign-in throttling, security log
  lib/access.cjs        role -> department, key -> department, who may write what
  lib/backups.cjs       start / stop / daily / manual backups and their rotation
  lib/revision.cjs      the app's revision order + the server's write guard (mayReplace)
  release/              Start-Windows.bat, Start-Demo.bat, Restore-Backup.bat, start-mac-linux.sh, INSTALL.txt
  __tests__/            Vitest (node environment): store, rules, http, sync
scripts/package-release.cjs   npm run package -> release/modern-mastiff-erp/ + .zip
  lib/demo.cjs          the demo server's accounts (= the app's DEMO_ACCOUNTS; a test keeps them equal)
src/core/server/        mode.ts (detection, demo flag), api.ts (typed endpoints), connection.ts (live updates, status),
                        context.ts (health, signed-in user, connection after start-up), boot.ts (start-up in server mode),
                        ServerStatusBanner.tsx (offline / signed-out banner)
src/core/lib/serverBackend.ts     DeviceBackend over /api/kv
src/core/lib/signedOutBackend.ts  the store of a page without a session: memory only, silent channel
src/core/layout/DemoBadge.tsx     DEMO label in every top bar (demo server only)
src/app/server/FirstRunSetup.tsx  first-run screen: company details + owner account (POST /api/setup)
src/app/server/ServerUnreachable.tsx  retry screen when the server cannot be reached at start-up
```

CLI: `node server.cjs [--port 8080] [--host 0.0.0.0] [--data DIR] [--app DIR] [--demo] [--no-open]`,
`--create-owner [--employee-id --email --name-en --name-ar --password --pin]` (prompts for what is missing; also the
recovery path when the owner is locked out), `--reset-password <employee id or email> [--password]`. Environment:
`PORT`, `HOST`, `DATA_DIR`, `APP_DIR`, `NO_OPEN`. Defaults: data in `data/` next to `server.cjs` (`data-demo/` and
port 8081 with `--demo`), app files in `app/` next to it, else `../dist` (the repo). A `server.lock` file
(`{ pid, port, host, instance, startedAt }`) holds the data folder for one process; the account commands and
`restore-backup.cjs` refuse to run while it is held. A lock counts while its process number runs and either it is
less than a minute old (a server still starting) or the server on its port answers `/api/health` with the same
random `instance`: a lock left by a power cut, whose process number now belongs to another program after the
restart, is taken over instead of refusing to start (`serverHolding` in `server.cjs`).

### 6.2 Detection and start-up

The server injects `<meta name="darwas-server" content="1">` into `index.html` (`data-demo="1"` added on the demo
server); `isServerMode()` and `isDemoServer()` read it synchronously (no network, no timeout). `DEMO_MODE`
(`core/auth/seed.ts`) is `isDemoServer()` in server mode, so one build serves both: a production server never seeds
sample data, never lists demo sign-ins and hides the demo-data panel; the demo server does all three and shows
`DemoBadge`. In server mode `main.tsx` runs `bootServerMode()`:

1. `GET /api/health` (network failure -> `ServerUnreachable`, retry) and `GET /api/company`, applied with
   `applyCompanyIdentity()` (`core/company.ts`) so every letterhead prints the details confirmed at first run.
2. `setupRequired` -> `setup`: `FirstRunSetup` is rendered (company details prefilled and editable; owner: names,
   employee ID, email, password with the 8+ / letter / digit rule, 4-digit PIN). `POST /api/setup` signs the owner in
   and the page loads `/group`.
3. `GET /api/auth/me`. 401 -> `signed-out`: the device store opens on `signedOutBackend.ts` (memory only, a channel to
   nobody, `localStorage` only for `settings`) and the app starts as usual, so the front page and the departments'
   own sign-in screens (password and PIN pad) work; nothing is read from or written to the server or this computer.
   A successful sign-in there loads the page again (`signInLoadsPage()`), now with a session.
4. Signed in: `claimBookkeeping('server:<generation>')` drops revision stamps/hand-over copies left by another copy of
   the data; `configureDeviceStore({ openBackend: openServerBackend, openChannel: BroadcastChannel + server events,
   localOnly: SERVER_LOCAL_ONLY_KEYS, migrateLocal: false, report: 'full' -> 'offline' })`, then `openDeviceStore()`.
   If the store did not open on the server backend the app is NOT started (it would otherwise fall back to
   localStorage and keep data on one computer). The banner root (`#server-status`) is mounted beside `#root`, then the
   app is imported as usual.

`serverContext()` (`core/server/context.ts`) returns `{ health, me, connection }` once started (`me` and `connection`
are `null` on a signed-out page). Per computer (`localStorage`): `settings` (language, theme), `ui-rail`,
`restaurant-kds-prefs`, `restaurant-pos-ui`; `auth` keeps no account there in server mode. Everything else,
`numbering` included, is shared on the server. The VAT fields of `settings` are mirrored to the shared store `tax`
(owner-only) by `settings.ts`.

### 6.3 Storage and backups

- `data/snapshot.json` (`{ format: 1, seq, entries: [[key, value|null, revRow|null, seq]] }`) + `data/journal.jsonl`
  (one line per committed batch: `{ s: seq, t: ms, o: [{ k, v?, r? }], c?: 1 }`). A commit is written and fsync'd
  before it is applied and answered. Compaction (start-up, and every 16 MB of journal): temp file, fsync, rename,
  fsync folder, then a new empty journal; lines at or below the snapshot's `seq` are skipped on load. A torn last
  line is ignored and cut off; a damaged earlier line stops the start-up (restore a backup).
- Keys: the app's `darwas:v1:*` keys (values and revision rows `"<rev> <parent>"`), cold keys
  `darwas:v1:archive:*`, and the server's own `sys:*` (`sys:user:<id>`, `sys:session:<sha256(token)>`,
  `sys:log:<time>`, `sys:company`, `sys:generation`) which `/api/kv` never exposes.
- `data/backups/*.json.gz` = gzip'd snapshot: `start-*` / `stop-*` (last 10 together), `daily-YYYY-MM-DD`
  (first commit of each Oman day; last 30), `manual-*` (last 10). A restore copies the current snapshot and journal
  to `before-restore-<time>/`, removes the journal, then writes the backup as the snapshot with a new
  `sys:generation` and without the backup's sessions (everyone signs in again); open pages see the new generation
  and reload.
- A disk that refuses a journal write (full) fails that commit only: the part of its line that reached the file is
  cut off again, so the next commit and the next start are clean. A compaction that fails is logged and retried
  later; the commits it would have folded are already in the journal.

### 6.4 Write semantics (the same contract as IndexedDB, enforced on the server)

`POST /api/kv/write` = one atomic commit. A write with a revision lands only if `mayReplace(stored, rev, parent)`:
nothing stored, or the revision is later AND the writer had seen what is stored (`parent` is the stored revision or
later — `builtOn` — or the write is `withdrawalOf` the stored one); a writer that sends no `parent` is held to the
revision order alone. Left-out writes come back as `[key, stored row]`. A write left out because it is already
there (same revision: a request sent again) or because the same browser session has since written a later revision
of that key (its requests overtook each other) does not stop the rest of the batch. Any other left-out write is a
conflict — another computer wrote the key meanwhile — and then NOTHING of the batch lands: every write is reported
with what is stored, and its revisions are remembered (in memory, the last 64 per key) so that a write built on one
of them (the computer's next action, made before it heard the answer) is a conflict too. Without this, the rest of a
lost action would sit on the server until its computer took it back, for the others to build on — a document kept
while the sequence that numbered it was refused, its number then issued again. On the client (`deviceStore.onFlushed`): a
left-out write whose stored revision is later -> the action is marked contested and the key re-read (the existing
take-back rule decides); left out although it orders later (the server refused stale work) -> `takeBackendVersion`
takes the server's value and takes back the rest of the action, and conflict listeners fire. 403 on any key -> the
whole batch is refused and handled the same way (never retried). Network errors -> kept pending, retried, banner.

A store whose saved state goes back to nothing (the take-back of the action that first created it) rehydrates to
its initial state (`initialWhenNothingStored`, the `merge` of `persistConfig`), not to what the window still had in
memory: zustand's own merge would keep the lost action and save it again with the next change.

Document numbers: `numbering` is a shared, revision-guarded key. Two computers issuing in the same instant: one
commit lands, the other action loses whole (number AND document) and the user is told to repeat it; no duplicate, no
gap (`server/__tests__/sync.test.ts` proves it with two clients issuing in parallel, and with three computers of
different departments issuing 0-10 ms apart without waiting for each other).

### 6.5 Accounts and security

- **Host check (DNS rebinding).** Every `/api/*` request must carry a `Host` that is an IP address, `localhost`, the server computer's own name (bare or with `.local`/`.lan`/`.home`) or a name listed in `ALLOWED_HOSTS` (comma separated); anything else is 403 `host_not_allowed`. A page of another site that points its own name at this server can therefore neither claim the owner account on a server not yet set up nor read data.

- Passwords: scrypt N=16384 r=8 p=1, 16-byte random salt, `scrypt:N:r:p:salt:hash`; PINs: scrypt N=4096 over
  `pin:<pin>`; constant-time compare. Password rule: 8+ characters with a letter and a digit. PIN: 4 digits, unique.
- Session: 256-bit random token in cookie `darwas_session` (HttpOnly, SameSite=Strict, Path=/, Max-Age 24h, Secure
  when served over TLS); the server stores only its SHA-256. Idle expiry 12 h, absolute 24 h. Deactivating a user
  or resetting their password ends their sessions. One cookie per browser: all windows of a browser share the
  server session (per-window identity remains the app's concern).
- Throttling: 5 wrong attempts within 15 min lock the account (`account:<user id>`, whether it is tried by employee
  ID or by email; `account:<identifier>` for a name that is no account), the department's PIN pad
  (`pin-pad:<ws>`) or approval PIN (`approval-pin:<ws>`) for 60 s; 20 failures from one IP within 15 min lock that
  IP for 5 min. Answer 429 `{ error: 'locked', retryAfter }`. (In memory: a restart clears locks.)
- Every `/api/*` route except `health`, `company`, `setup` and the sign-in routes needs a session (401).
  Every non-GET needs `X-Requested-With: darwas` and, when an `Origin` header is sent, the same host (403 `csrf`).
- First run: `POST /api/setup` is accepted only while the server has no user. The demo server (`--demo`) instead
  creates the demo accounts on its first start (`ensureDemoAccounts`, ids `usr_<employee id>`); its sample data is
  written by the app, dated today, the first time each department is opened (by whoever may write it).
- A sign-in on a browser that already holds a session ends that session (its token leaves the cookie); its live
  streams are closed quietly so the browser's other windows reconnect with the new session.
- Writes: `canWriteKey(user, key)` — `logistics*` / `construction*` / `restaurant*` keys need that department
  (or the owner); `ledger`, `audit`, `numbering`, `ui-*`, `archive:audit-*` are shared by every signed-in user; any
  other key (`tax`, future group stores) is owner-only. Reads are open to every signed-in user.
- Headers on every answer: CSP (`default-src 'self'`, inline scripts of index.html by hash, `frame-ancestors
  'none'`, `object-src 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, COOP/CORP same-origin; `/api` answers `Cache-Control: no-store`. Body limits: 64 KB for
  account routes, 64 MB for data writes. Static paths are resolved inside `app/` only.

In the app (`core/auth`, server mode): the user list holds only public fields (`salt`/`passwordHash` empty,
`pinHash: 'server'` when a PIN is set), fetched from `GET /api/users` at start-up and on every `users` event; the
session mirrors the server's (`signIn` / `signInWithPin` start it; the first window that loads on a new session writes
its sign-in to the audit trail once). `logout` writes the audit entry, flushes, ends the server session and reloads
the page (signed out). `switchWorkspace` follows with `POST /api/auth/switch`. Locks come from the server's 429
`retryAfter`, so `lockSecondsRemaining` & co. count down from it. `checkManagerPin` records a server-approved
(department, PIN) for 30 s; `verifyManagerPin` inside the store action honours it (a store action stays synchronous).
User administration goes through the server and then writes the same audit entries as device mode, as the signed-in
owner. Error codes added for server mode: `LoginError` `network`; `UserAdminError` `invalid_employee_id`,
`invalid_email`, `invalid_name`, `network`, `server_refused`.

### 6.6 Endpoints

All JSON. Errors: `{ error: '<code>', ...details }` with the status shown.

| Method & path | Auth | Body -> answer |
| --- | --- | --- |
| `GET /api/health` | none | `{ app: 'modern-mastiff-erp', server: 1, ok, demo, setupRequired, generation, seq, time }` |
| `GET /api/company` | none | `{ company: { name_en, name_ar, cr, tin } }` |
| `GET /api/setup` | none | `{ required, company }` |
| `POST /api/setup` | none, only while no user exists (else 409 `already_set_up`) | `{ company?: Partial<company>, owner: { employeeId, email, name_en, name_ar, password, pin?, branchId? } }` -> signed in as the owner (`SignedIn`, cookie). 400 `invalid_employee_id` / `invalid_email` / `invalid_name` / `weak_password` / `invalid_pin` / `invalid_company` |
| `POST /api/auth/login` | none | `{ workspace?, identifier, password }` (workspace left out: the user's own) -> `SignedIn` `{ user: ServerUser, session: { workspace, method, startedAt, expiresAt } }` + cookie. 401 `invalid_credentials`, 429 `locked`, 403 `inactive` / `wrong_department` |
| `POST /api/auth/pin` | none | `{ workspace, pin }` -> `SignedIn`. Also 403 `pin_not_enabled` |
| `POST /api/auth/logout` | cookie | `{}` -> `{ ok }`, clears the cookie, ends the session and its live streams |
| `GET /api/auth/me` | session | `SignedIn` (401 when not signed in) |
| `POST /api/auth/switch` | session | `{ workspace }` -> `SignedIn` (owner moves between departments; 403 otherwise) |
| `POST /api/auth/verify-manager-pin` | session | `{ workspace, pin }` -> `{ approver: ServerUser }`; 403 `invalid_pin`, 429 `locked` |
| `GET /api/users` | session | `{ users: ServerUser[] }` (public fields + `hasPin`; never hashes) |
| `POST /api/users` | owner | `NewServerUser` -> 201 `{ user }`; 409 `duplicate_employee_id` / `duplicate_email` / `duplicate_pin`, 400 as setup |
| `PATCH /api/users/:id` | owner | `{ name_ar?, name_en?, email?, role?, branchId?, phone? }` -> `{ user }`; 409 `cannot_change_self` / `last_super_admin` / `duplicate_email` |
| `POST /api/users/:id/active` | owner | `{ active }` -> `{ user }` (deactivation signs the user out) |
| `POST /api/users/:id/password` | owner | `{ password }` -> `{ user }` (their other sessions end) |
| `POST /api/users/:id/pin` | owner | `{ pin: '1234' \| null }` -> `{ user }` |
| `GET /api/security-log?limit=` | owner | `{ entries: [{ at, type, user?, by?, workspace?, ip?, ... }] }` (sign-ins, failures, user administration, backups; last 2000 kept) |
| `GET /api/kv` | session | `{ seq, generation, entries: [[key, value]] }` — warm values and revision rows (`darwas:v1:rev:<name>`) |
| `GET /api/kv/seq` | session | `{ seq, generation }` |
| `POST /api/kv/get` | session | `{ keys }` -> `{ seq, values }` (revision-row keys allowed) |
| `POST /api/kv/write` | session + per key | `{ writes: [{ key, value, rev, parent? }], blind? }` -> `{ seq, skipped: [[key, storedRow]] }`; 403 `{ error: 'forbidden', keys }` |
| `POST /api/kv/put` | session + per key | `{ entries: [[key, value]], delete?: [key] }` -> `{ seq }` |
| `POST /api/kv/delete` | session + per key | `{ keys }` -> `{ seq }` |
| `POST /api/kv/clear` | owner | `{}` -> `{ seq }` (a manual backup is made first; live streams get `reset`) |
| `GET /api/kv/cold?key=` / `POST /api/kv/cold` / `GET /api/kv/cold-keys?prefix=` | session (+ per key to write) | `{ value }` / `{ key, value }` -> `{ seq }` / `{ keys }` |
| `GET /api/kv/changes?since=N` | session | `{ seq, generation, complete, keys, revs, values, parents }` — every key changed after commit N |
| `GET /api/events?client=<id>&since=N` (or `Last-Event-ID`) | session | Server-Sent Events: `hello { seq, generation }`, then (if behind) one `changed` catch-up, then live `changed { seq, writer, keys, revs, values, parents }`, `seq { seq }` (a commit without app keys), `users` (user list changed), `reset`, `signed-out`, and `ping { seq, generation }` every 15 s |
| `GET /api/backups` | owner | `{ enabled, dataDir, backupDir, latest, lastError, backups: [{ name, kind, size, createdAt }] }` |
| `POST /api/backups` | owner | `{}` -> 201 `{ backup }` |
| `GET /api/backups/:name` | owner | the `.json.gz` file (attachment) |

Client helpers for all of these: `src/core/server/api.ts` (`serverLogin`, `serverPinLogin`, `serverLogout`,
`serverMe`, `serverSwitchWorkspace`, `serverVerifyManagerPin`, `serverUsers`, `serverCreateUser`, `serverUpdateUser`,
`serverSetUserActive`, `serverResetPassword`, `serverSetUserPin`, `serverSetup`, `serverSetupStatus`,
`serverCompany`, `serverBackups`, `serverBackupNow`, `backupDownloadUrl`); failures throw `ServerError`
(`status`, `code`, `data`; status 0 = network).

### 6.7 Live updates, catch-up, offline

`connection.ts` opens `/api/events` (with `fetch`, so the same code runs in tests) after the first load, from the
loaded `seq`. `changed` events become the device store's `changed` messages (values, revisions, parents), so stores
rehydrate and the conflict rule applies exactly as between windows. A gap in sequence numbers, a `ping` ahead of
this window, or an answer showing a later `seq` triggers `GET /api/kv/changes?since=`. Before every pointer/key
action the connection checks `GET /api/kv/seq` (at most once a second). Reconnect backoff 0.5 s -> 15 s; 40 s
without any event restarts the stream. A window hidden for 20 s lets its stream go (a browser keeps at most six
connections to one server, and each stream holds one) and catches up from its `seq` when shown again. Out of reach for 2.5 s -> state `offline`: `ServerStatusBanner` shows "Not
connected to the office server — changes are not being saved" and makes `#root` inert (nothing can be clicked or
typed) until the connection is back; writes in flight stay queued and are retried. 401 anywhere -> `signed-out`
banner with "Sign in again". A different `generation` (restored backup) or a server `seq` below this window's ->
the page reloads.

### 6.8 Testing

- `npx vitest run server` — store (torn line, crash between snapshot and journal, compaction), rules (revision order
  = app's, `mayReplace`, role map = `ROLES`, key map, backup rotation, restore), http (scrypt, cookie flags, lockout,
  session expiry, deactivation, approval PIN, 401/403/CSRF/Origin, revision guard, SSE), sync (two device stores on
  one in-process server: live changes, no duplicate or missing document numbers under parallel issuing, catch-up).
- `src/core/__tests__/serverAuth.test.ts` — the app's `core/auth` in server mode against the real server in-process:
  sign-in, PIN sign-in, lockout countdown, network failure, the user list without hashes, the approval PIN (server
  check then the action's synchronous check, lock), user administration with its audit entries, owner only.
- `SERVER_E2E_PORT=8111 E2E_PORT=5611 npx playwright test e2e/server.spec.ts` builds the app into a temp folder,
  starts the real server on an empty temp data folder and checks: first-run setup (prefilled company, password rule)
  -> the owner in the Group portal, signs out and in again on the app's own sign-in screen -> adds a logistics manager
  in Users (no hash in `/api/users`, audit entry); API refusals (401 signed out, 409 second setup, 403 without the CSRF
  header); two browser contexts: a client and then a waybill created on A appear on B without a reload, the waybill
  is in `/api/kv`, the server is stopped (offline banner) and started again (banner gone, data kept), the next waybill
  on B continues the sequence and opens on A; five wrong passwords lock the account (429 from another computer too);
  then the same port serves `--demo` on a fresh folder: DEMO label, demo accounts listed, sample waybills, café PIN
  sign-in, and a discount at the till approved by the manager's PIN as checked by the server (a cashier's refused).
