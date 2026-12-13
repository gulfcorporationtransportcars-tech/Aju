# درواس الحديثة ش م م | Darwas Al Hadithah LLC — operations platform

A bilingual (Arabic / English) multi-sector operations and ERP platform for Darwas Al Hadithah LLC, a limited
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

The platform needs no server: it is a single-page application that keeps its data on the device (see "Where the
data lives" below), so `dist/` can be served by any static web server.

## Demo accounts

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

This is a local-first application. Every department's records, the group ledger and the audit trail are kept in the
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

State at handover: the typecheck is clean, 2,111 unit tests pass, and all 127 end-to-end tests pass in Chromium
(gateway, each department, the group portal and device storage). Each workspace was built module by module, integrated,
then audited independently for specification compliance and quality, fixed, and re-verified by a separate agent.

## Before using it for real business

The application is complete as a single-device system, but several things belong to a server in a real deployment:

- **Sign-in is checked in the browser.** Passwords are stored hashed, but the user list lives on the device, so
  anyone with access to the device's browser storage could change it. A live deployment needs server-side
  authentication (or a company identity provider) and server-side checks of every role permission.
- **Data stays on one device.** There is no backup and no sharing between devices. A real deployment needs a
  backend database with backups; the store actions in each department's `data/` folder are the natural place to
  call it (see section 5 of `docs/ARCHITECTURE.md`).
- **Two windows on one device** share data, but if two people act on the same records at the very same
  instant (within the fraction of a second one action takes), one of the two actions is undone whole and that
  person is told to repeat it. Nothing is ever saved in part. A server would settle such collisions instead.
- **Saving as a window closes.** A change made in the very moment a page is closed is written to the device
  database in that same instant. In measurements it always landed when a window was closed, and landed 59 times in 60
  when the page navigated away in the same instant with the browser's storage completely full: a browser can still
  drop that last write. A server-side store removes this edge.
- **The audit trail is tamper-evident, not tamper-proof.** Its hash chain shows any edit, but an attacker with
  device access could rewrite the whole chain. Anchor it on a server for real assurance.
- **Tax documents.** Have the invoice and receipt layouts and the VAT treatment confirmed by your tax adviser against
  the current requirements of Oman's Tax Authority, including any e-invoicing obligations, before issuing them to
  customers.
- **Payment terminals and delivery apps** are recorded manually (card reference, app order number); there is no
  integration with a card terminal or a delivery platform.
