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
  from memory at once. `settings`, `auth` and `numbering` live in `localStorage`; every other store lives in the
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
- Manager overrides (POS discount / void) use `verifyManagerPin(workspace, pin)`.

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
server and is ready to wrap as a desktop app. To move to a hosted multi-device
deployment, replace the storage backend (`core/lib/deviceBackend.ts`, behind the facade in
`core/lib/deviceStore.ts`) and the credential check in `core/auth` with your API — store actions are the only
writers, so they are the natural seam for server calls. Sign-in, roles and the audit trail's hash chain are
enforced in the browser today; a live deployment must enforce them on the server (see README.md).
