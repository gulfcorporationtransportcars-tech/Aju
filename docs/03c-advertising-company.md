# Step 3C: Advertising (8A, 8B, 8C), influencers, shipping, documents & HR

| Part | Contents | Status |
|---|---|---|
| 3A | Foundation, approvals engine, catalogue, inventory | ✅ Done |
| 3B | Purchasing, sales & CRM, finance & VAT | ✅ Done |
| **3C** | **Advertising (8A, 8B, 8C), influencers, shipping, documents & HR** | ✅ Done (this document) |

This finishes the backend. Step 4 starts the admin screens.

**Tests:** 117 passing in total (34 shared, 83 API). Part 3C adds:

- `apps/api/test/advertising.e2e.test.ts` (24 tests): a full in-house campaign, then a full agency-client cycle, with every amount checked against the books.
- `apps/api/test/company.e2e.test.ts` (10 tests): the licence vault, shipping, and HR with the WPS file.
- `packages/shared/test/marketing.test.ts`: templates, discounts, CSV import, UTM links, slot prices.

**Database change:** migration `20261203000000_agency_billing` adds:

- `AdClient.emirate`, for the VAT place of supply.
- `AdSlotBooking.invoiceId`, so a booking is billed once.
- `Invoice.servicePeriod`, so a contract is billed once per month.

**New ledger accounts:** 2300 Salaries payable and 6100 Salaries & commissions.

**Seeded on every install:**

- UAE marketing seasons for 2026 and 2027.
- 6 agency service packages.
- 6 LUXORA ad slots.
- Lead sources.
- The SHAMS trade licence record (no. 2541889.01, expired 27 Oct 2026, file still to upload).

---

## 1. The campaign life cycle (8A + 8C)

```
DRAFT ──compliance check──► COMPLIANCE_CHECK ──submit──► PENDING_APPROVAL
  ▲            │ fails                                         │ Manager (Althaf Najeeb)
  └────────────┘ (list of problems)                     approve│        reject → DRAFT
                                                               ▼
                                     APPROVED ──launch──► LIVE ⇄ PAUSED ──► COMPLETED
                                                               (creatives go LIVE too)
```

- Only DRAFT or COMPLIANCE_CHECK campaigns can be edited. An edit sends the campaign back to DRAFT, so it must pass the check again.
- Marketing can't approve its own campaign. Only the Manager (or his delegate) can.

### The 6-point compliance check (8C)

| # | Check | How it is decided |
|---|---|---|
| 1 | Brand logo permission | Every brand in the campaign has `adLogoPermission` (set on the brand, with a note) |
| 2 | Proof the stock is original | Every product has a batch with a supplier invoice attached (uploading one marks the batch verified) |
| 3 | Pricing not misleading | Promotions are sensible (0–90% off); marketing also confirms by hand |
| 4 | Arabic copy | Creatives with English copy also have Arabic copy; marketing confirms the Arabic was reviewed |
| 5 | Influencer permits | Every booked influencer has a UAE Media Council permit valid until the campaign ends |
| 6 | Company media licence | LUXORA's own Media Council licence is on file and valid until the campaign ends |

The result is saved as a record, so each approval can show what was checked and when.

## 2. Marketing tools (8A)

| Tool | What it does |
|---|---|
| **Creatives** | Versions, comments, Manager approval. For agency clients, the client then approves in the portal. |
| **AI copy assistant** | English and Arabic drafts in 7 tones (Luxury, Ramadan/Eid, National Day, Valentine's, DSF, White Friday, B2B). Built-in templates for now; any AI provider can be added behind the same interface. Every draft is logged. |
| **Content calendar** | Planned posts and campaigns, shown against UAE seasons. |
| **Social posts** | Scheduled only with an approved creative, on an approved or live campaign, from an active account. |
| **Broadcasts** | Email, SMS or WhatsApp to a segment. Sends **only** to people who agreed to receive marketing and haven't opted out. Every message has an unsubscribe link, open to the public. WhatsApp needs a Meta-approved template. |
| **Promotions & coupons** | % off, fixed off, or free gift. One code, or a batch of codes (e.g. per influencer). Checks dates, uses, minimum order, and B2B/retail. |
| **Landing pages** | Built from blocks, each with its own form. A form submission becomes a CRM lead credited to the campaign. |
| **Tracking links** | Short links (`/public/go/<code>`) add UTM tags and count clicks. Only http/https addresses are allowed. |
| **Pixels** | Meta, TikTok, Google and Snap pixel IDs for the website (Step 6). |
| **Ad spend** | In-house: Dr 6000 Advertising / Cr Bank. Over-budget campaigns alert the Manager. |
| **Results** | Typed in, or imported as a CSV straight from Meta, TikTok or Google (common column names are understood). |
| **Analytics** | Impressions, clicks, CTR, CPC, CPM, leads, CPL, revenue and ROAS, per campaign and per channel. Revenue comes from orders and leads credited to the campaign (sales invoices from a campaign order are credited automatically). |

## 3. Influencers (8A)

```
Deal PROPOSED ─submit (permit must be valid through the campaign)─► Manager approves ─► CONFIRMED
   ─► content submitted ─► PUBLISHED (post links) ─► PAID (fee from the bank)
```

- **Product gifts** come out of stock FEFO and are booked at cost: Dr 5120 Influencer gifts / Cr 1200 Inventory.
- **Fees** are booked as ad spend on the campaign: Dr 6000 / Cr Bank.
- Each influencer's page shows total cost (fees plus gifts) and permit status. A separate list shows permits that will soon expire.

## 4. Agency services for outside clients (8B)

```
Proposal (from service packages, +5% VAT) ─► Manager approves ─► client sees it in the portal
   ─► client accepts ─► contract (DRAFT) ─► client signs + LUXORA signatory signs ─► ACTIVE
```

| Item | Rule |
|---|---|
| **Media budget** | The client's own ad money. Approved by the Manager. Top-ups post Dr Bank / Cr **2150 Client media funds** (a liability, not income). Spend posts Dr 2150 / Cr Bank, never to LUXORA's own advertising cost. Spending more than the balance is refused. Below 10% left, the Manager and the client are alerted. Unused money can be refunded. |
| **LUXORA ad space** | Booking slots (homepage hero, category, sidebar, newsletter, WhatsApp, B2B banner) are priced per week or per send. The slot row is locked while booking, so two clients can't buy the same space. A booking needs an approved creative before it is confirmed. |
| **Monthly invoice** | Raised by Accounts (or the Manager). Includes: contract retainer lines; % of the month's ad spend, with the package minimum applied; banner bookings not yet billed; any extra lines. 5% VAT. Posts Dr 1100 / Cr 4100 Agency income / Cr 4200 Ad space income / Cr 2100 VAT. The same month can't be billed twice. |
| **Reports** | Monthly or per campaign, with KPIs and recommendations. The client sees only reports that have been sent. |
| **Tasks & time** | Team time is costed by hour (from salary, or a set rate). It feeds **profit per client**: revenue − team cost − direct cost. |

### The client portal (`/portal/client`)

The client sees only their own data:

- dashboard, campaigns, results
- designs waiting for them (after the Manager has approved them), with approve or request changes
- proposals and contracts to accept and sign
- invoices, media budget with each spend, reports, and banner bookings

Another client's records return "not found". LUXORA staff can't use the portal.

## 5. Documents & licences

- **Document types:** trade licence, establishment card, VAT certificate, Media Council licence, insurance, Flexi-Desk tenancy, supplier invoices, airway bills, permits, employee papers, and more. Each document belongs to one record (company, customer, supplier, batch, employee, influencer, ad client or shipment).
- **Expiry alerts:** sent at **90, 60, 30, 7 and 0 days**, once each. The worker runs them daily; the Manager can also run them by hand. Urgent alerts also go by push, WhatsApp and email.
- **Renewing:** setting a new expiry date clears the old alerts, so the next cycle starts fresh.
- **Licences panel:** shows each company licence as VALID, EXPIRING or EXPIRED, which critical ones are missing, and which have no file uploaded yet.
- **Protected:** company licences and certificates can't be deleted. Upload the renewal instead.

## 6. Shipping & export

- **Shipments:** own driver, courier, air, sea or road. Numbered `LUX-SHP-YYYY-NNNN`. Tracking follows allowed steps only (for example, a delivered shipment can't go back to in transit).
- **Export pack:** the data for the commercial invoice, packing list (batch, expiry, origin) and certificate-of-origin request. Uses HS code 3303.00.10. Includes a dangerous-goods note: perfume is UN 1266, class 3, by air.
- **Export evidence:** a list of zero-rated export invoices still missing an airway bill or bill of lading, with the VAT at risk if the evidence never arrives.

## 7. HR & payroll

- **Employee records:** salary and allowances, IBAN, MOHRE personal ID, Emirates ID, visa and passport. Salary figures are left out of the audit log. Visa, Emirates ID and passport expiries are listed ahead of time.
- **Leave:** staff request their own leave; HR approves or rejects it. Overlapping leave is refused.
- **Payroll** (once per month):
  - Pay = basic + allowances + the month's sales commission − unpaid leave ((basic + allowances) ÷ 30 per day) − other deductions.
  - Posts Dr 6100 / Cr 2300.
- **Paying:** Dr 2300 / Cr Bank. Commissions are marked paid.
- **WPS file (.SIF):** EDR lines plus the SCR line, from the `hr.wps` setting (employer MOL ID and bank routing codes).

---

## API reference (new in 3C)

All routes are under `/api/v1`. Unless stated otherwise, staff need the permission shown.

| Area | Routes | Permission |
|---|---|---|
| Campaigns | `GET/POST /marketing/campaigns`, `GET/PATCH /marketing/campaigns/:id`, `POST :id/compliance-check`, `:id/submit`, `:id/launch`, `:id/pause`, `:id/complete`, `:id/cancel` | marketing:read / manage |
| Results | `POST :id/metrics`, `:id/metrics/import-csv`, `GET/POST :id/spend`, `POST :id/attributions`, `GET :id/analytics`, `GET /marketing/analytics` | marketing |
| Creatives | `GET/POST /marketing/creatives`, `GET/PATCH :id`, `POST :id/submit`, `:id/versions`, `:id/comments`, `:id/archive`, `POST /marketing/creatives/ai-copy`, `GET ai-copy/history` | marketing |
| Planning | `GET/PATCH /marketing/seasons`, `GET/POST/PATCH /marketing/calendar` | marketing |
| Social | `/marketing/social-accounts`, `/marketing/social-posts` (+ `:id/cancel`, `:id/published`) | marketing |
| Audience | `/marketing/segments` (+ `:id/preview`), `/marketing/templates`, `/marketing/broadcasts` (+ `:id/send`), `/marketing/opt-outs` | marketing |
| Offers | `/marketing/promotions` (+ `:id/coupons`), `GET /marketing/coupons/:code/check` | marketing |
| Web | `/marketing/landing-pages` (+ publish, unpublish, submissions), `/marketing/campaigns/:id/utm-links`, `/marketing/pixels` | marketing |
| Influencers | `/marketing/influencers` (+ `:id/gifts`, `permits/expiring`), `/marketing/influencers/deals` (+ submit, content-submitted, published, results, pay, cancel) | marketing |
| Agency | `/agency/clients`, `/agency/packages`, `/agency/proposals` (+ submit, accept, reject), `/agency/contracts` (+ sign, end), `/agency/media-budgets` (+ top-ups, refund), `/agency/slots` (+ availability), `/agency/bookings` (+ confirm, cancel), `/agency/reports` (+ send), `/agency/tasks`, `/agency/time` | agency:read / manage |
| Agency billing | `POST /agency/contracts/:id/invoice` | finance:manage |
| Client portal | `/portal/client/dashboard`, `campaigns`, `creatives` (+ decision), `proposals` (+ accept, reject), `contracts` (+ sign), `invoices`, `media-budgets`, `reports`, `bookings` | portal:client |
| Public (no login) | `GET /public/lp/:slug`, `POST /public/lp/:slug/submit`, `GET /public/go/:code`, `POST /public/unsubscribe`, `GET /public/pixels` | none (rate-limited) |
| Documents | `GET/POST /documents`, `GET company-status`, `GET/PATCH/DELETE /documents/:id`, `POST expiry-alerts/run` | document:read / manage |
| Shipping | `GET/POST /shipping/shipments`, `GET/PATCH :id`, `POST :id/events`, `GET :id/export-pack`, `GET /shipping/export-evidence` | shipping:manage / sales:read |
| HR | `/hr/employees`, `GET /hr/expiries`, `GET/POST /hr/leave` (+ approve, reject), `POST /hr/payroll/run`, `GET /hr/payroll/:period`, `POST :period/pay`, `GET :period/wps` | hr:read / manage (leave: any staff, for themselves) |

## What the tests prove (worked example)

**In-house National Day campaign:**

- The compliance check fails on 5 points. Each is fixed, and the rerun passes.
- Manager approval, then launch.
- The broadcast reaches only the 1 customer who agreed and didn't opt out (out of 3).
- Coupon UAE55 takes AED 172.50 off a 1,150 order. It is refused on a 400 order (minimum 500).
- The landing page form becomes a CRM lead credited to the campaign.
- Spend 2,000; 80,000 impressions; 1,600 clicks; AED 9,000 revenue. Result: CTR 2.00%, CPC 1.25, CPM 25.00, CPL 66.67, ROAS 4.50.
- Influencer: 2 bottles gifted at cost (AED 800 to 5120; stock 20 → 18) and a 1,500 fee paid.

**Agency client Noor Beauty Lounge:**

- Proposal 9,000 + 450 VAT. The client accepts it and both sides sign.
- Media budget: top-up 10,000. Spend 6,000, then 3,600 (a 4,500 spend is refused because only 4,000 is left). The low-balance alert fires at AED 400.
- Hero banner, 2 weeks, AED 5,000. A double-booked sidebar is refused.
- Monthly invoice: 7,500 retainer + 1,500 ads management (15% of 9,600 is 1,440, so the 1,500 minimum applies) + 5,000 banner = 14,000 + 700 VAT = 14,700. Paid.
- Profit: 14,000 − 10 h × 100 = 13,000 (92.86%).
- The unused 400 is refunded, so 2150 goes back to 0.
- Bank ends at 11,200. The trial balance and balance sheet both balance.

**Payroll:** 6,000 + 3,000 with 2 days of unpaid leave gives a net of 8,400. The WPS line is `EDR,…,30,8400.00,0.00,2`.

## Open points for the Manager

1. **Trade licence expired on 27 Oct 2026.** Renew it with SHAMS and upload the new copy. The system already alerts about it.
2. **UAE Media Council licence:** upload it. **No campaign can pass the compliance check without it.**
3. **Islamic season dates** (Ramadan, Eid) for 2026–27 are estimates. Adjust them in Seasons when the moon sighting is announced.
4. **WPS file format:** confirm the SIF layout and routing codes with LUXORA's bank before the first live salary run, then fill in the `hr.wps` setting.
5. **Agency VAT** is always charged at 5%. Services to a client outside the UAE may qualify for zero-rating; ask the tax adviser before billing one.
6. **Reverse charge on imports** (from 3B) still needs the tax adviser's confirmation.
7. **Marketing broadcasts** are queued, not sent. The email, SMS and WhatsApp providers are connected in Step 8.
