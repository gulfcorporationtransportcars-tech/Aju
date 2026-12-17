# درواس الحديثة ش م م | Modern Mastiff LLC — operations platform

A bilingual (Arabic / English) multi-sector operations and ERP platform for Modern Mastiff LLC, a limited
liability company registered in Oman (C.R. 1248706, TIN 1367238, head office in Sur, South Al Sharqiyah).

It covers the company's three lines of business and a group portal for the owner:

| Workspace | Address | For |
| --- | --- | --- |
| Logistics Services (S13) | `/logistics` | Trips and dispatch, bilingual waybills with QR tracking, fleet and driver compliance, fuel and workshop costs, freight tax invoices, trip margins, receivables |
| Building Materials & Construction (S42 & S63) | `/construction` | SKU catalogue in several units, counter and wholesale sales from quotation to tax invoice, purchasing, projects and BOQs, site requisitions, progress certificates (IPCs), retention, variations, subcontracts |
| Restaurants & Cafés (S28) | `/restaurants-cafe` | Touch point of sale for dine-in, takeaway, drive-up and delivery, kitchen and barista display, shifts and cash drawer, recipe costing with stock deduction, wastage, menu, analytics, licence renewals |
| Group Executive Portal | `/group` | Consolidated profit and loss across the three sectors, VAT summary, group ledger, users and roles, tamper-evident audit log, tax settings |

Every screen switches between Arabic (right to left) and English (left to right) instantly, in light and dark
themes, including the front page and the sign-in pages. Amounts are Omani rials with exactly three decimals
(baisa). VAT is 5% by default and configurable; tax invoices and receipts carry the C.R. and TIN.

## Running it

Requirements: Node.js 22 or later and npm.

```bash
npm install
npm run dev          # http://localhost:5173
```

Open the front page, choose a department, and sign in with one of the demo accounts below (each sign-in page also
lists its own). To build and serve the production bundle:

```bash
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/ locally
```

Served by any static web server, `dist/` runs on its own: it keeps its data in that browser (see "Where the data
lives" below). For an office with several computers, run it on the office server instead.

## Running it for real: the office server

One computer in the office runs the server; every other computer, laptop or tablet on the office network opens it
in a browser and works on the same data. The server needs Node.js 18 or later and nothing else (no database, no npm
packages).

```bash
npm run package      # builds release/modern-mastiff-erp/ and release/modern-mastiff-erp.zip
```

Copy the zip to the server computer, unzip it, and double-click `Start-Windows.bat` (or run `./start-mac-linux.sh`).
The window shows the address for the other computers (`http://<server-ip>:8080`); Windows asks once to allow
Node.js on the network. `INSTALL.txt` in the zip walks an office through it: firewall, first start, where the data
and backups are, restoring a backup (`Restore-Backup.bat`), moving the server to another computer.

**First start (production).** The data folder is empty, so the first page anyone opens is the first-run setup:
confirm the company details (prefilled with Modern Mastiff LLC / درواس الحديثة ش م م, C.R. 1248706, TIN 1367238,
editable; they are then printed on every document) and create the owner account (name in both languages, employee
ID, email, a password of at least 8 characters with a letter and a digit, a 4-digit approval PIN). The owner lands in
the Group Executive Portal and adds everyone else under Users. A production server has no sample data and shows no
demo sign-ins: every department starts empty (logistics: no clients, vehicles or trips; construction: only the
walk-in customer; group ledger and audit trail empty). The café has its branch, floor plan and delivery channels and an
empty menu: categories and items are added under Menu, ingredients and recipes under Inventory and Recipes.

**Signing in.** Each department's own sign-in page (password, and the café's PIN pad) checks the account on the
server; approval PINs (discounts, voids, credit and dispatch overrides) are checked by the server too, and user
administration in the Group portal changes the accounts on the server, with an audit entry naming who did it.

**Demo.** `Start-Demo.bat` (or `node server.cjs --demo`) runs the demo separately: port 8081, its own `data-demo/`
folder, the demo accounts below, today's sample data in every department (filled in as each department is first
opened) and a DEMO label in every top bar. It never touches the real data.

From the repository, after `npm run build`: `npm run server -- --port 8111 --data /tmp/mm-data` (add `--demo` for the
demo; see `node server/server.cjs --help`). An owner account can always be added on the server computer with
`node server.cjs --create-owner` (the recovery path), and a password reset with
`node server.cjs --reset-password <employee ID>`.

What the server does (details in section 6 of `docs/ARCHITECTURE.md`):

- **Shared data, live.** Every change is saved on the server and pushed to the other computers within a moment.
  Two computers acting on the same records in the same instant: one action is kept, the other is undone whole and
  that person is told to repeat it. Document numbers are never issued twice and leave no gaps.
- **Durable storage without a database engine.** Every saved change is written to disk (and flushed) before the
  computer is told it is saved; a power cut loses nothing that was confirmed.
- **Backups**: at every start and stop, every day, and on demand from Group Executive Portal > Settings (where the
  owner can also download one); `Restore-Backup.bat` puts one back.
- **Accounts on the server**: passwords and PINs hashed with scrypt, sessions in HttpOnly cookies that expire,
  lockout after five wrong attempts, and each department may only change its own records.
- **Offline**: if the server cannot be reached, every screen says so and stops accepting input until it is back.

## Demo accounts

These accounts exist in the in-browser demo (`npm run dev`, `npm run preview`) and on the demo server
(`Start-Demo.bat`); a production office server has none (its owner creates the real accounts).

Staff can sign in only to their own department; the group owner can sign in anywhere and switch department from
the top bar without signing out ("Switch sector"). The café sign-in page also has a PIN pad. Approval PINs (for
discounts, voids, credit-limit overrides and similar) are the PINs of the managers and the owner.

| Employee ID | Name | Role | Password | PIN |
| --- | --- | --- | --- | --- |
| DH-0001 | Salim bin Hamad Al Ghailani | Group Owner / Super-Admin (all departments) | `Darwas@2026` | 9999 |
| LG-1001 | Khalid bin Said Al Mukhaini | Logistics Manager | `Logistics@2026` | 1313 (approvals) |
| LG-1002 | Nasser bin Ali Al Alawi | Dispatcher | `Dispatch@2026` | |
| LG-1003 | Rashid bin Mohammed Al Harthi | Fleet & Workshop Supervisor | `Fleet@2026` | |
| LG-1004 | Maryam bint Abdullah Al Sinani | Freight Accountant | `Accounts@2026` | |
| CN-2001 | Eng. Ahmed bin Salim Al Farsi | Division Manager | `Build@2026` | 4263 (approvals) |
| CN-2002 | Yousuf bin Khamis Al Balushi | Counter & Wholesale Sales | `Sales@2026` | |
| CN-2003 | Hilal bin Saif Al Rashdi | Procurement Officer | `Procure@2026` | |
| CN-2004 | Said bin Juma Al Jaafari | Storekeeper | `Store@2026` | |
| CN-2005 | Eng. Fatma bint Nasser Al Hashmi | Site Engineer | `Site@2026` | |
| CN-2006 | Rajesh Kumar | Quantity Surveyor | `Survey@2026` | |
| RC-3001 | Aisha bint Khalfan Al Wahaibi | Branch Manager (Muscat Branch 1) | `Cafe@2026` | 1234 |
| RC-3002 | Mohammed bin Rashid Al Salti | Cashier | `Cashier@2026` | 1111 |
| RC-3003 | Imran Khan | Waiter | `Waiter@2026` | 2222 |
| RC-3004 | Chef Hassan Al Masri | Chef | `Chef@2026` | 3333 |
| RC-3005 | Laila bint Salim Al Riyami | Barista | `Barista@2026` | 4444 |

Accounts can also sign in with their email address (shown on each sign-in page). Five wrong passwords or PINs
lock that sign-in for a minute, and five wrong approval PINs lock approvals in that department for a minute.

## Company profile as configured

Held in `src/core/company.ts` and printed on every letterhead, invoice and receipt:

- **Head office**: Sur, South Al Sharqiyah Governorate, P.O. Box 60, P.C. 111.
- **Muscat Branch (Branch 1)**: South Al Mawaleh, Al Seeb, power of attorney 46442634, municipal licence
  L3326069 (activity 561007). The café is set up for this branch; more branches can be added.
- **Contact**: +968 71209583.
- **Currency**: Omani rial (OMR / ر.ع.), three decimals.
- **VAT**: 5% by default; rate, on/off and whether menu prices include VAT are changed by the owner in Group portal →
  Settings.
- **Fiscal year**: 1 January to 31 December.

## Where the data lives

On the office server, everything (accounts included) is kept in the server's data folder and shared by every
computer; see above and `INSTALL.txt`. Served on its own (`npm run dev`, any static web server), the platform is a
local-first application. Every department's records, the group ledger and the audit trail are kept in the
browser's database (IndexedDB) on the device. Small settings, the user list and document numbering are kept in the
browser's local storage, and each browser window has its own signed-in session. Several windows on one device share
the same data (a till and a kitchen display, for example), and a change made in one appears in the others without
a reload. If the device stops accepting writes (storage full, or a private window), every workspace shows a warning.

On first start the platform loads realistic demo data for all three departments: trips and waybills across Oman's
corridors, a building-materials catalogue with projects and certificates, a café menu with recipes, open tables and
kitchen tickets, and nearly two years of monthly ledger history (the current and previous fiscal years) so the
group statements and year-on-year comparisons are meaningful. **Reset demo data** in
the account menu erases everything on the device and starts again from that data.

## Project layout

```
src/
  app/                 front page, sign-in pages, routing
  core/                shared by every workspace
    auth/              users, roles, sessions, PINs, lockouts
    ledger/            group ledger (every posting of every sector), P&L, VAT
    audit/             hash-chained audit trail with archive segments
    lib/               persistence (device database), hooks, CSV, ids
    ui/ charts/ print/ component kit, SVG charts, A4 and 80 mm printing
    layout/            workspace shell (sidebar, top bar, guards)
    i18n/ money.ts date.ts company.ts settings.ts numbering.ts
  sectors/
    logistics/         data/ (store, rules, seed) and pages/ by module
    construction/
    restaurant/
  group/               Group Executive Portal
e2e/                   Playwright end-to-end tests
docs/
  ARCHITECTURE.md      conventions every change must follow (money, RTL, stores, roles)
  KIT-REFERENCE.md     the shared components and how to use them
```

Each department owns its data layer (a store whose actions are the only writers, pure selectors, seed data) and its
screens. Every money or stock action posts to the shared group ledger and writes an audit entry, so the group
portal's figures always agree with the departments.

## Checks

```bash
npm run typecheck                                  # whole project
npm test                                           # unit and component tests (Vitest)
npx playwright test --trace off                    # end-to-end tests in Chromium (starts its own dev server)
E2E_PORT=4321 npx playwright test e2e/group.spec.ts --trace off   # one suite on a private port
```

`e2e/server.spec.ts` builds the app, starts the real office server on `SERVER_E2E_PORT` with a temporary data folder
and runs the first-run setup, sign-in, user administration, two computers working live, a restart, the lockout and
the demo server. Each workspace was built module by module, integrated,
then audited independently for specification compliance and quality, fixed, and re-verified by a separate agent.

## Before using it for real business

Run it on the office server (above). Its limits, and what remains outside it:

- **One signed-in person per browser.** The server's session is a cookie, shared by every window of a browser:
  signing in as someone else in one window signs that browser in as them (the other windows carry on as before on
  screen, but the server records their changes as the new person's). Give each person their own computer, or their
  own browser profile, for clean audit trails.
- **Approval PINs are checked by the server before the action**; the approval is then honoured on that computer for
  30 seconds for that PIN in that department (an action repeated after a conflict does not ask again).
- **One server, one office network.** The server is meant for the office LAN over plain HTTP. To reach it from
  outside the office, put it behind a VPN or an HTTPS reverse proxy; do not expose port 8080 to the internet.
- **Reading is not restricted by department.** Every signed-in person's browser receives all the company's records
  (changes are restricted by department); the screens show each person only their department.
- **The shared records are shared for writing too.** Every department posts to the group ledger, the audit trail and
  the document sequences, so the server lets every signed-in person change those stores; it checks that a change was
  made on the current figures, not what it contains. The audit trail's hash chain shows an edit made outside the app.
- **Sign-in locks are kept in memory**: restarting the server lifts them.
- **Backups are on the same disk** until someone copies them elsewhere; copy the backups folder regularly.
- **Two computers (or windows) acting on the same records at the very same instant**: one of the two actions is
  undone whole and that person is told to repeat it. Nothing is ever saved in part.
- **Saving as a window closes.** A change made in the very moment a page is closed is sent in that same instant
  (with the server: as a request that outlives the page when it is under 64 KB). A browser can still drop that last
  write; the action before it is always saved.
- **The audit trail is tamper-evident, not tamper-proof.** Its hash chain shows any edit; with the office server
  it lives on the server, but the server computer's administrator could still rewrite it.
- **Tax documents.** Have the invoice and receipt layouts and the VAT treatment confirmed by your tax adviser against
  the current requirements of Oman's Tax Authority, including any e-invoicing obligations, before issuing them to
  customers.
- **Payment terminals and delivery apps** are recorded manually (card reference, app order number); there is no
  integration with a card terminal or a delivery platform.
