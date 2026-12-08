# Step 4A: The staff panel: sign-in, layout, Manager dashboard and approvals

| Part | Contents | Status |
|---|---|---|
| **4A** | **App shell: sign-in, English/Arabic layout, Manager dashboard, approvals inbox, delegation, notifications** | ✅ Done (this document) |
| 4B | Module screens: catalogue, inventory, purchasing, sales & CRM, finance & VAT, reports, documents, shipping, HR, settings | ✅ Done (docs/04b) |

The advertising screens (campaigns, creatives, influencers, agency, client portal) are Step 5.

**New:**

- `apps/admin`: the staff panel (Next.js 16 + next-intl + Tailwind CSS 4).
- `packages/i18n`: the English and Arabic text.
- API endpoint `GET /api/v1/dashboard/manager`.

**Tests:** 148 in total.

| Suite | Tests |
|---|---|
| Shared | 34 |
| API (7 new, for the dashboard) | 90 |
| Admin unit tests | 8 |
| Browser tests (real API and real app in Chromium) | 15 |
| Check that Arabic and English have the same 176 text keys | 1 |

---

## 1. What the staff see

| Screen | What it does |
|---|---|
| **Sign in** (`/en/login`, `/ar/login`) | Email and password. Clear messages for a wrong password, too many attempts, or a customer trying the staff login. |
| **Manager dashboard** (`/en`) | One screen for Althaf Najeeb, in order of urgency (details below). |
| **Staff home** | Everyone else sees their own requests waiting for a decision and their unread notifications. They never see company-wide figures. |
| **Approvals** (`/approvals`) | Tabs: *Waiting for me*, *I asked for*, *Everything* (Manager only). Filter waiting or all. Opening a request shows its details and amount in AED, with **Approve** / **Reject** and a note. A rejection must give a reason, because the requester sees it. Requesters can withdraw their own request. |
| **Delegation** (`/approvals/delegation`) | The Manager hands his approvals to a colleague for set dates (e.g. a business trip) and can stop it early. Every decision is still in the audit log. |
| **Notifications** | Unread or all, with links to the record, and mark-as-read. A badge in the top bar shows the unread count. |
| **Later screens** | Menu items for 4B and Step 5 open a short "coming in the next part" page. Sections a user may not open return "page not found". |

### The Manager dashboard

1. **Alerts:** expired or expiring licences, overdue invoices, low stock, batches expiring within 90 days, and campaigns near their budget.
2. **Eight figures:**
   - sales today and this month (with the change on last month)
   - gross profit on goods and net profit
   - cash and bank (with what is owed to suppliers)
   - what customers owe (and how much is overdue)
   - stock value at cost (and how many items are low)
   - ad spend this month with ROAS
   - live campaigns
3. **Waiting for your approval:** the oldest requests first, each one tap from a decision.
4. **Licences & documents:** each with days left and whether the file has been uploaded.
5. **Sales this month (before VAT)** by brand, customer type, country and top customers. Each shows the amount and share as text, with a table view, so nothing depends on colour.
6. **Licensed activities:** the 7 SHAMS activities and the modules that use each.

All amounts are in AED. "Today" and "this month" are Dubai time. Profit comes from the ledger, so it always matches the accounts.

### English and Arabic

- Every page exists in both languages: `/en/...` and `/ar/...`. The language button keeps you on the same page.
- **Arabic is right to left:** the menu moves to the right, bars grow from the right, and the drawer slides in from the right.
- Arabic uses Arabic typefaces (Amiri for headings, IBM Plex Sans Arabic for text) but keeps Western digits (9,750 د.إ), as UAE invoices and banks do.
- Plurals follow Arabic grammar (one, two, few, many).
- A test fails if a phrase exists in one language but not the other.

### Phones

The panel works on a phone for salespeople in the field:

- the menu becomes a drawer
- figures stack in one column
- sign-out moves into the menu
- the page never scrolls sideways (a browser test checks this at 390 px)

### Look

LUXORA's palette:

| Element | Colour |
|---|---|
| Menu | Black |
| Wordmark and highlights | Gold #C9A646 |
| Page background | Ivory |
| Chart bars | Deeper gold #A8862F |

The bars use the deeper gold because #C9A646 is too faint on white. Headings use Cormorant Garamond with lining digits for money; body text uses Inter.

## 2. How sign-in works (security)

- **Tokens stay off the page:**
  - The browser never holds an API token.
  - The admin server signs in on the user's behalf and keeps the tokens in **httpOnly cookies**, which page scripts can't read (a browser test checks this).
  - Only the admin server talks to the API.
- **Quiet renewal:**
  - The access token lasts 15 minutes.
  - Just before it runs out, the admin's proxy swaps the refresh token for a new pair and returns to the same page.
  - The user notices nothing. A browser test deletes the access token and checks that the page still loads.
- **Staff only:** customer and ad-client logins are refused here (they use the portal in Step 6).
- **Sign out** revokes the refresh token in the API, not just the cookie.
- **No open redirects:** "return to" links must stay on the same site.
- **Login limits per person:**
  - The admin forwards each visitor's IP, so the API's limit of 10 logins a minute applies per person, not to the whole office.
  - This relies on nginx adding the real IP (Step 8). The admin must not be exposed without it.
- **Page headers:** the panel can't be framed (clickjacking), sends no referrer to other sites, and tells search engines not to index it.

## 3. API added in 4A

`GET /api/v1/dashboard/manager[?asOf=…]` needs the new permission `dashboard:manager` (the Manager has it through `*`). It returns:

| Field | Contents |
|---|---|
| `sales` | `todayAed`, `invoicesToday`, `monthAed`, `lastMonthAed`, `changePct` |
| `profit` | `grossProfitOnGoodsAed`, `netProfitAed` |
| `cash` | `totalAed` and per-account balances |
| `receivables` | `totalAed`, `overdueAed`, `overdueCount` |
| `payables` | `totalAed` |
| `stock` | `valueAed`, low stock items, batches expiring within 90 days |
| `advertising` | live campaigns, `monthSpendAed`, `monthRevenueAed`, `roas`, campaigns near budget |
| `approvals` | count and the oldest waiting requests |
| `documents` | documents expiring within 90 days |
| `charts` | by brand, customer type, country, top customers |
| `alerts` | each with `kind` + `params`, so the screen can phrase it in Arabic |
| `licensedActivities` | the 7 SHAMS activities and their modules |

Also:

- The licensed-activities map is in `packages/shared/src/company.ts`, so the API and screens share one list.
- Fixed while building the dashboard: brand sales briefly had VAT taken off twice (invoice line totals already exclude VAT). The test caught it before commit.

## 4. Running it

```bash
pnpm install
pnpm build                       # shared → db → api → admin
# API (see docs/03a for its .env)
pnpm dev:api                     # http://localhost:4000
# Staff panel
cp apps/admin/.env.example apps/admin/.env.local   # API_URL=http://localhost:4000
pnpm dev:admin                   # http://localhost:3001 → /en/login
```

Sign in as the Manager with the email and password given to `seed` (see docs/03a).

**Browser tests:**

- `pnpm e2e` creates a separate `luxora_e2e` database, applies migrations, seeds it, starts the built API on port 4100 and the panel on port 3101, then runs Chromium.
- It needs Postgres running and `pnpm build` done first.
- On a new machine, run `npx playwright install chromium` once.

**Building:** `next build` downloads the Google fonts once, so the build machine needs internet access. The running app doesn't.

## 5. Notes

- **Approval titles and alert names** come from the records (e.g. "Corner Perfumes: credit limit AED 20,000, 30 days"), so they show in the language they were written in. Labels, buttons, statuses and alert sentences are fully translated.
- **No dark mode:** the panel has one light theme (ivory). A dark theme can be added later from the same colour tokens.
- **Dashboard refresh:** figures load each time the page opens. There is no live auto-refresh yet; pulling down or reloading updates them.

**Next: Step 4B.** The screens for each module: catalogue and prices, stock and batches, purchase orders and goods receipts, quotations → orders → deliveries → invoices, customers and credit, payments and cheques, VAT return, reports, documents, shipping, HR and settings.
