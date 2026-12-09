# Step 7: Demo Data

**Files:** `packages/db/src/seed-demo.ts`, `packages/db/src/demo/catalogue.ts`,
`packages/db/src/demo/api-client.ts`
**Command:** `pnpm db:seed:demo`
**Test:** `apps/api/test/demo-seed.e2e.test.ts`

The demo data gives every screen something real to show: a month of wholesale trading,
LUXORA's own live campaign, an agency client with a signed contract, and a few requests
waiting in the Manager's approval inbox. It is for trying the system out and for training.
**Do not load it into the live database** (see "Before going live" below).

---

## 1. Two seeds

| Seed | Command | What it adds | Where it runs |
|---|---|---|---|
| Core | `pnpm db:seed` | Company profile, roles and permissions, approval rules, currencies, countries, warehouses (Deira, In Transit), chart of accounts, bank account, marketing seasons, agency packages, ad slots, lead sources, the Manager's account, the SHAMS trade licence record | Every install, including production |
| Demo | `pnpm db:seed:demo` | Everything in this document | Local, staging and training copies only |

The core seed is unchanged. The demo seed needs the core seed first.

## 2. How the demo seed works

- **Reference data goes straight in with Prisma**: fragrance families, notes, brands,
  products, variants, suppliers, users, retail shoppers, influencers and a few documents.
- **Anything with business rules goes through the API**, over HTTP, logged in as the person
  who would do it in real life (the Manager, Sales, Warehouse, Accounts or Marketing, and
  the ad client in the client portal). Opening stock, purchase orders and goods receipts,
  customers with credit limits, sales orders, deliveries, tax invoices, payments, cheques,
  campaigns, compliance checks, approvals, the agency proposal and contract, the media
  budget and the agency invoice all use the same code as the staff panel. So every journal
  entry, stock movement, document number, approval record and audit log line is genuine.
  The test checks that the trial balance and balance sheet balance and that "goods received
  not invoiced" ends at zero.
- **Safe to run twice.** Each item is looked up first (SKU, company name, a `[demo:…]`
  marker in the notes, a payment reference...) and only created if it is missing. A
  multi-step flow (order → confirm → deliver → invoice → payment) carries on from where it
  stopped, so if a run fails half way, fix the cause and run it again. A second complete
  run makes no API calls at all.
- **Refuses production.** With `NODE_ENV=production` it stops unless you add `--force`.
- **Checks it is talking to the right database**: on its first login it compares the
  user ID the API returns with the one in its own database, and stops if they differ.
- Dates are relative to the day you run it (the live campaign started 10 days ago, the
  cheque is due in 2 days...), so the dashboard always looks current. Invoices are dated on
  the day of the run.

### Running it

```bash
# 1. Database ready, core seed done (see README)
pnpm db:seed                         # needs MANAGER_PASSWORD

# 2. Start the API against the same database
pnpm dev:api                         # http://localhost:4000

# 3. In another terminal
MANAGER_PASSWORD='...' pnpm db:seed:demo
# DEMO_API_URL defaults to http://localhost:4000/api/v1
```

It takes a few seconds and makes about 170 API calls.

## 3. What is in it

### Catalogue: 16 brands, 30 products, 38 variants

| Brand | Category | Origin | Logo in ads | Products |
|---|---|---|---|---|
| Parfums de Marly | Niche | France | ✅ | Layton (+ tester), Delina (+ tester), Pegasus |
| Initio | Niche | France | ✅ | Oud for Greatness (+ tester), Side Effect |
| Amouage | Niche | Oman | ✅ | Interlude Man (+ tester), Reflection Man |
| Byredo | Niche | Sweden | ✅ | Gypsy Water, Bal d'Afrique |
| Ex Nihilo | Niche | France | ✅ | Fleur Narcotique (+ tester) |
| Kilian Paris | Niche | France | ✅ | Angels' Share, Love, Don't Be Shy |
| Tom Ford | Designer | USA | ✅ | Oud Wood (+ tester), Tobacco Vanille |
| Chanel | Designer | France | ❌ | Bleu de Chanel, Coco Mademoiselle |
| Dior | Designer | France | ✅ | Sauvage (+ tester), Miss Dior |
| Louis Vuitton | Designer | France | ❌ | Imagination, Ombre Nomade |
| Hermès | Designer | France | ❌ | Terre d'Hermès, Twilly d'Hermès |
| Creed | Niche | UK | ✅ | Aventus (+ tester), Silver Mountain Water |
| Nishane | Niche | Türkiye | ✅ | Hacivat, Ani |
| Memo Paris | Niche | France | ✅ | African Leather |
| Mizensir | Niche | Switzerland | ✅ | Perfect Oud |
| Penhaligon's | Niche | UK | ✅ | Halfeti, The Tragedy of Lord George |

- Each product has its Arabic name, concentration, gender, fragrance family, top/heart/base
  notes, launch year and an English and Arabic description, and is published on the
  storefront and the B2B portal.
- **Prices** are sample figures worked out from the storefront price: tier A is 55% of
  retail, B +4%, C +8%, minimum selling price 5% under A, cost about 72% of A, and an
  export price in USD. Testers are 15% cheaper.
- **Barcodes** are in the GS1 "in-store" range (they start with 200), so they can never be
  confused with a real product's barcode. HS code 3303.00.10 on every variant.
- **No pictures and no brand logos.** LUXORA needs the brand owners' permission to use
  them. Ad creatives use plain placeholder images (placehold.co, black/ivory with the word
  LUXORA). The "Logo in ads" column is sample data: Chanel, Louis Vuitton and Hermès are set
  to "no permission" so the compliance check has something to catch.

### Stock

- **Opening stock** for all 38 variants in the Deira warehouse (24 boxed bottles and 6
  testers each, more for the best sellers), valued at cost; posted Dr 1200 Inventory /
  Cr 3900 Opening balance equity.
- **Supplier invoices** are attached to every opening batch except Louis Vuitton and
  Hermès (no proof that they are original, so they can't be advertised as such).
- **Alerts on purpose:** Twilly d'Hermès and Ombre Nomade are at or below their reorder
  level; one Fleur Narcotique tester batch expires in 75 days.
- A **third-party warehouse** in Sharjah (empty).

### Purchasing: 4 suppliers, 3 purchase orders

| Supplier | Country | Used for |
|---|---|---|
| Riviera Fragrance Distribution SARL | France, EUR | **Import PO** of 24 Oud for Greatness + 24 Layton at EUR 4.00 = AED 24,480 (above AED 20,000: Manager approval), received with freight AED 900 and customs duty AED 1,224 in the landed cost. Supplier bill left **unpaid** (shows under money owed). |
| Gulf Luxury Brands Distribution LLC | UAE, AED | **Local PO** of Tom Ford and Dior, AED 17,160 + 5% VAT, received and **paid**. |
| Deira Freight & Clearing LLC | UAE | Freight bill AED 900 + VAT, paid; customs duty paid from the bank. |
| London Niche Supply Ltd | UK, GBP | A **draft PO** for Penhaligon's, not sent yet. |

### Customers

| Customer | Type | Emirate / country | Tier | Credit | In the demo |
|---|---|---|---|---|---|
| Al Mansoori Perfumes Trading LLC | Retailer | Dubai | A | AED 100,000 / 45 days | Order invoiced and paid by transfer |
| Bloom Beauty Salon LLC | Salon | Sharjah | C | AED 30,000 / 30 days | Invoice half paid; trade licence expires in 40 days; a 15%-off quotation waits for the Manager |
| Oud Al Khaleej Perfumes LLC | Retailer | Abu Dhabi | B | AED 50,000 / 30 days | **B2B portal login**; order from the DSF campaign; post-dated cheque due in 2 days |
| Glow & Go Online Store | Online seller | Dubai | B | AED 25,000 / 30 days | Order from the DSF campaign, paid; a credit increase to AED 40,000 waits for the Manager |
| Pearl Beauty Lounge | Salon | Ajman | C | Cash | Small order paid in cash |
| Scent Hub Distribution LLC | Distributor | Ras Al Khaimah | A | AED 80,000 / 60 days | Large Dior / Chanel order, unpaid (on credit) |
| Emirates Corporate Gifts LLC | Corporate | Abu Dhabi | B | AED 20,000 / 30 days | Order confirmed, stock reserved, **not delivered yet** |
| Al Salmiya Perfumes Co. | **Export buyer** | Kuwait | Export | Cash | Zero-rated export invoice, paid |

All are looked after by Sara Khan (Sales), so her 2% commission builds up. Plus three
**retail shoppers** (one with a store account) and four **leads** in the pipeline (New,
Contacted, Sample sent, Negotiation) with three sales activities.

### Money

- **AED 750,000 share capital** in the bank (a sample opening balance: replace it with the
  real opening balances).
- **7 tax / export invoices** from the sales orders and **1 agency invoice**: open
  receivables, money owed to the French supplier, a cheque to deposit.
- **3 expenses** (Flexi desk fee, courier, scanner and label printer), with VAT.
- The Manager's dashboard shows this month's sales, gross and net profit, cash, money owed
  in and out, stock value, ad spend against revenue, and the alerts below.

### Advertising: 3 campaigns, 2 ad clients, 2 influencers

| Campaign | Owner | Status | What's in it |
|---|---|---|---|
| **Eid Al Etihad & DSF: Niche Icons** | LUXORA (8A) | **Live** | Layton, Oud for Greatness, Interlude Man, Aventus; budget AED 25,000 over Instagram, TikTok, Google and WhatsApp. Two creatives in English and Arabic, passed the 6-point compliance check, approved by the Manager. AED 11,650 platform spend plus the AED 2,500 influencer fee, 9 days of results per channel, coupon **DSF10**, published landing page `/lp/dsf-trade-prices`, a tracking link, a scheduled Instagram post, and an influencer (gift of 2 testers at cost, fee paid). Two of the sales orders are credited to it, so ROAS is worked out from real invoices. |
| **Valentine's 2027: Gifts for Two** | LUXORA (8A) | **Draft** | Kilian Paris and Byredo; one English-only creative (the compliance check will ask for Arabic); an influencer deal waiting for approval. |
| **Velvet Rose: DSF bridal season** | Agency client (8B) | **Live** | For Velvet Rose Beauty Salon: lead ads on Instagram and TikTok, a banner the Manager approved and the **client approved in her portal**, results for 3 days. |

**Agency clients (8B):**

- **Velvet Rose Beauty Salon LLC** (Dubai salon): proposal (Social media Pro + Paid ads
  management) approved by the Manager, accepted and signed by the client in the portal, then
  signed by the Manager → **active contract**. **Media budget** AED 15,000 topped up
  (held in 2150 Client media funds, not income), AED 5,400 spent. Two-week storefront hero
  banner booked. This month's **agency invoice** (retainer + ads management + banner = AED
  14,000 + VAT) is unpaid. Team time logged; monthly report sent to the portal.
- **Shopnest Beauty Online FZ-LLC** (online beauty retailer): proposal **sent**, waiting
  for the client to accept it in the portal.

**Influencers:** Layla Scent Diaries (Instagram and TikTok; her Media Council permit
expires in 50 days, just after the campaign ends) and Oud & Oak Reviews (TikTok). Both are
fictional, marked "(demo)".

### Documents

- The **SHAMS trade licence** from the core seed is left as it is: it expired on
  **27 October 2026**, so the dashboard shows a red "expired" alert. That is intentional:
  renewing it is the Manager's first open point.
- **UAE Media Council licence** with a placeholder number `MC-DEMO-2026-0457`, valid for
  about 10 months, so campaigns can pass the compliance check. Replace it with the real
  licence.
- Trade licence copies for two customers (Bloom's expires in 40 days).

### Waiting for the Manager (approval inbox)

1. Sara Khan's quotation for Bloom Beauty Salon at 15% off: below the minimum price.
2. Sara Khan's request to raise Glow & Go's credit limit to AED 40,000 / 45 days.
3. Maya Haddad's influencer deal with Oud & Oak Reviews for the Valentine's campaign.

## 4. Demo logins

| Who | Email | Password | Where |
|---|---|---|---|
| Althaf Najeeb, Manager (Super Admin) | `MANAGER_EMAIL` (default `althaf@luxora.ae`) | your `MANAGER_PASSWORD` from the core seed | Staff panel |
| Sara Khan, Sales Executive | `sales@luxora.ae` | `Demo-Staff-2026!` | Staff panel |
| Wasim Ahmed, Warehouse | `warehouse@luxora.ae` | `Demo-Staff-2026!` | Staff panel |
| Asha Menon, Accountant | `accounts@luxora.ae` | `Demo-Staff-2026!` | Staff panel |
| Maya Haddad, Marketing Manager | `marketing@luxora.ae` | `Demo-Staff-2026!` | Staff panel |
| Oud Al Khaleej Perfumes (B2B customer) | `buyer@oudalkhaleej.example` | `Demo-B2B-2026!` | B2B portal (`/b2b`) |
| Velvet Rose Beauty Salon (ad client) | `owner@velvetrose.example` | `Demo-Client-2026!` | Client portal (`/client`) |
| Shopnest Beauty Online (ad client) | `marketing@shopnest.example` | `Demo-Client-2026!` | Client portal (`/client`) |
| Fatima Rahman (retail shopper) | `fatima.r@example.com` | `Demo-Shop-2026!` | Storefront account |

Every outside email address uses the reserved `.example` domains, so nothing can ever be
sent to a real person. Phone numbers follow a `+971 50 000 …` pattern.

## 5. Before going live

- **Never run the demo seed on the production database.** Production gets the core seed
  only. If a demo was loaded by mistake, restore the database from the backup taken just
  before (see `docs/08-deployment.md`), or start again from an empty database.
- If a staging or training copy is reachable from the internet, **change every demo
  password** (Settings → Users), or suspend the demo users.
- Replace the placeholder Media Council licence number and the sample opening capital.

## 6. The test

`apps/api/test/demo-seed.e2e.test.ts` (part of `pnpm test`) empties the test database,
runs the core seed and the demo seed, then runs both again, and checks:

- 16 brands, 30 products, 8 customers, 2 ad clients, 3 campaigns, 8 sales orders;
- the second run finds everything and makes **no** API calls;
- the trial balance and the balance sheet balance, and account 2050 (goods received not
  invoiced) is zero;
- the dashboard shows sales, 3 pending approvals, 1 live in-house and 1 live client
  campaign, and 2 low-stock items;
- the SHAMS trade licence still expires on 2026-10-27;
- no stock level is negative.

---

**Next: Step 8, the worker, Docker, deployment and CI (`docs/08-deployment.md`).**
