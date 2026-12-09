# Steps 5B and 5C: Agency services (8B) and PDF documents

| Part | Contents | Status |
|---|---|---|
| 5A | LUXORA's own advertising and the UAE compliance check | ✅ Done |
| **5B** | **Agency clients: proposals, contracts, media budgets, ad space, invoices, reports, tasks and time** | ✅ Done (this document) |
| **5C** | **PDFs: tax invoice, quotation, agency contract, monthly client report (English and Arabic)** | ✅ Done (this document) |

**Tests:** 190 in total, plus the text check.

| Suite | Tests |
|---|---|
| Shared | 34 |
| API | 90 |
| Admin unit tests | 21 |
| Browser tests | 45 |

- **New browser tests:** 5, in `apps/admin/e2e/agency.spec.ts`. They take a client from first contact to a paid-for report, and check that real PDF files are produced.
- **Text check:** Arabic and English both have all 1,649 keys, and every message parses.

The ad-client portal, where clients accept proposals, sign contracts, approve designs and see results, is part of the web app (`apps/web`, Step 6). It uses the `/portal/client/*` API.

---

## 1. Agency screens (Advertising → Agency clients)

| Screen | What it does |
|---|---|
| **Clients** | <ul><li>List with status, account manager, money owed and profit</li><li>New client: company, TRN, licence, contact details and emirate (the emirate sets the box on the VAT return)</li></ul> |
| **Client page** | <ul><li>**Headline figures:** revenue (invoiced fees, excluding VAT), team cost (hours logged × hourly cost), profit and margin, money owed</li><li>**Contracts:** signatures from both sides, PDF, sign for LUXORA (the Manager only), end</li><li>**Monthly invoice:** one per month per contract; adds the retainer, the % of the month's ad spend (with its minimum), banner space not yet billed and any extra lines, plus 5% VAT</li><li>**Media budgets, proposals, campaigns, portal logins and details**</li></ul> |
| **Proposals** | <ul><li>Built from service packages (the price fills in) or typed services, plus 5% VAT</li><li>The Manager approves; then the client accepts in the portal (or staff record the answer)</li><li>Accepting creates a contract that both sides sign</li></ul> |
| **Media budget** | <ul><li>The client's own ad money, kept apart from LUXORA's</li><li>Money received is posted to the bank as a client payment</li><li>Ad spend is taken from it; it can't go below zero</li><li>Low-balance alert to the Manager and the client</li><li>Refund what is left, then close it</li></ul> |
| **Ad space** | <ul><li>LUXORA's store banners, newsletter and WhatsApp slots, with prices</li><li>A booking is held until an approved design is attached, then confirmed</li><li>A slot can't be double-booked beyond its limit</li></ul> |
| **Reports** | <ul><li>Monthly results per client: impressions, clicks, leads, spend and ROAS, with recommendations</li><li>Sending puts the report in the client portal; PDF in either language</li></ul> |
| **Tasks & time** | <ul><li>Agency tasks by client, with priority and status</li><li>Time logs count in the client's profit</li></ul> |
| **Service packages** | <ul><li>The services LUXORA sells and how they are billed: monthly, per campaign, per piece or % of spend</li></ul> |

## 2. PDF documents (5C)

- **Printable pages** live at `/{locale}/print/{invoice|quotation|contract|report}/{id}`.
  - They are A4 and bilingual, with the company name, TRN and address taken from Settings.
  - They also carry the signatory and a stamp box.
- **The download link** is `/api/files/pdf/{kind}/{id}?lang=en|ar`.
  - The admin server opens the printable page in headless Chromium with the user's own session, so the usual permissions apply.
  - It then returns `application/pdf`. An unknown kind or a missing document gives 404.
- **PDF buttons** are on the invoice, quotation, agency contract and report screens.
- **Settings:**
  - `CHROMIUM_PATH` is the Chromium binary. The Docker image installs one.
  - `ADMIN_INTERNAL_URL` is the address the server uses to reach itself. It defaults to `http://127.0.0.1:$PORT` (port 3001 if unset).
