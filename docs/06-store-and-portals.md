# Step 6: The online shop, the B2B portal and the ad-client portal

| Part | Contents | Status |
|---|---|---|
| **6** | **`apps/web`: retail shop, B2B ordering portal, advertising-client portal, campaign landing pages; the API behind the shop and the B2B portal** | ✅ Done (this document) |

**New:**

- `apps/web`: the Next.js app for everyone outside LUXORA (port 3000).
- `apps/api/src/store`: shop catalogue, bag, checkout, card payments, shopper accounts.
- `apps/api/src/b2b-portal`: the wholesale portal for trade customers.
- `packages/shared/src/retail.ts`: VAT-inclusive totals for web orders.
- `packages/i18n/web`: the web app's English and Arabic text (800 keys).
- One small migration: `MOCK` added to `PaymentGateway`, so test payments are never stored as a real gateway.

**Tests:** all passing.

| Suite | Tests |
|---|---|
| Shared (6 new, for web order totals) | 40 |
| API (30 new: 17 shop, 13 B2B portal) | 120 |
| Web unit tests | 8 |
| Web browser tests (real API and real app in Chromium) | 30 |
| Arabic and English text check | admin 1,490 keys, web 800 keys |

---

## 1. What outside users see

All pages exist in English and Arabic: `/en/…` and `/ar/…`. Arabic reads right to left and keeps Western digits (1,350 د.إ). Every page is built for a phone first; a browser test checks that the key pages never scroll sideways at 390 px.

### The shop (public)

| Page | What it does |
|---|---|
| **Home** `/en` | Black and gold hero, three promises (free delivery from AED 300, cash on delivery, gift wrapping), new arrivals, the houses, and a pointer for trade buyers. |
| **Collection** `/en/shop` | Filters for brand, gender, strength (EDP, EDT…), fragrance family and price, plus sort and search. The filters are a normal form, so every filtered list has its own address. On phones they fold under "Filters". |
| **Brand** `/en/brands/[slug]` | The house's story and its perfumes, with the same filters. |
| **Product** `/en/product/[slug]` | Images (swipe on phones), sizes with their prices and "was" prices, stock ("only a few left" at 3 or fewer), quantity, add to bag, wishlist, the notes pyramid (top, heart, base), details, reviews and more from the same house. |
| **Bag** `/en/cart` | Change or remove items, promo code, delivery, total with the VAT it includes. Items that sold out meanwhile are marked and block checkout. |
| **Checkout** `/en/checkout` | Contact, UAE address with the seven emirates, cash on delivery or card, gift wrap with a message, news opt-in. A signed-in shopper's details are filled in. |
| **Confirmation** `/en/order/[number]` | The order, what to pay on delivery or that the card payment arrived, delivery address, gift note. |
| **Track an order** `/en/order` | Order number + email. |
| **Account** `/en/account` | Sign up, my orders, one order, wishlist, saved address. |
| **Unsubscribe** `/en/unsubscribe` | Email, WhatsApp or SMS; the address can come pre-filled from the link in the message. |

**Prices on the shop include 5% VAT**, as UAE consumer prices must. Delivery is AED 20 (VAT included) and free from AED 300 after any discount.

**Images:** products without a photo show a drawn gold bottle, so the shop never shows a broken image.

### The B2B portal `/en/b2b`

For approved trade customers (user type `B2B_CUSTOMER`, linked to one customer).

| Page | What it does |
|---|---|
| **Catalogue** | Account summary (credit available, outstanding, overdue invoices), then every trade item at *their* price (their approved price list with volume breaks, otherwise their tier), the RRP, and live free stock (shown up to "100+"). Search by SKU, barcode, name or brand; filter by brand or in stock. |
| **Quick order** | Type or scan SKUs or barcodes with quantities, or upload a CSV from Excel (`sku,quantity`; the browser reads the file, the API reads the lines). Each line is checked: unknown codes and "more than in stock now" are shown before anything is added. |
| **Your order** | Change quantities, see totals with VAT and the credit left after this order, add a PO number, notes and a "needed by" date, place the order. A credit-limit refusal shows the limit, what is already used and the order value; a stock refusal shows what is free. |
| **Orders** | List and detail (with deliveries and the invoice), and **Order again**, which copies the lines into the order at today's prices. |
| **Invoices** | List with balance and overdue marks; the bilingual tax invoice, ready to print. |
| **Statement** | Invoices, credit notes and payments with a running balance, for any dates. |
| **Price list** | A CSV that opens in Excel, with their own prices, volume breaks, RRP and stock. It is downloaded through the web server with the customer's own sign-in. |

### The ad-client portal `/en/client`

For advertising clients (user type `AD_CLIENT`), on the existing `/portal/client/*` API from Step 3C.

Overview (amount due, media budget left, latest report, designs waiting, running campaigns with their results) · Campaigns and results by channel · Designs: approve, or ask for changes (a comment is required) · Proposals: accept or decline · Contracts: sign · Invoices · Media budget with top-ups and spend · Monthly reports · Banner bookings.

### Campaign pages

- **Landing pages** `/en/lp/[slug]`: the blocks built in the staff panel (hero, text, image, video link, form, call to action, FAQ, testimonials; others show their headline and text), in the page's own language and direction. The enquiry form posts to `/public/lp/:slug/submit` with the `utm_*` tags from the address, so the lead is credited to the campaign.
- **Tracking links** `/go/[code]`: the web server asks the API (which counts the click) and follows its redirect, only to an http(s) address. Unknown codes go to the home page.
- **Pixels:** the active Meta, Google, TikTok and Snapchat pixels (`/public/pixels`) load on public pages after the page is interactive. Pixel ids are checked to be plain letters, digits and dashes before they go into a script.
- **UTM tags** in any shop address are remembered for 30 days, so an order placed later is credited to the campaign.

### Search engines

Title and description per page, canonical link, `hreflang` links for English and Arabic (English is `x-default`), schema.org `Product` data with one offer per size (price in AED, stock, barcode as GTIN), `sitemap.xml` with every product and brand in both languages, and `robots.txt` that keeps out the bag, checkout and signed-in areas. Signed-in pages also send `X-Robots-Tag: noindex`.

## 2. Signing in and security

- **One sign-in page** for shoppers, trade customers and ad clients. After signing in, each goes to their own area (`/account`, `/b2b`, `/client`). A "go back to" link is only followed inside that area (shoppers may also go back to the shop), and never off the site.
- **Staff are refused** here: their tokens are revoked at once and they are pointed to the staff panel.
- **Tokens stay off the page**, as in the staff panel: the web server signs in on the user's behalf and keeps the tokens in httpOnly cookies. The cookie names differ from the staff panel's (`lxw_…`), because cookies on one host are shared between ports and a shopper session must never mix with a staff session. The 15-minute token is renewed quietly before it runs out.
- **Visitor IP** is forwarded to the API (`X-Forwarded-For`), so the login and checkout limits apply per person.
- **Outside users only see their own data.** The API filters every portal query by the signed-in user's own customer, ad client or shopper record; another customer's order or invoice is "not found", even with its id. The web app never sends an id that decides whose data is shown.
- **No cost prices leave the API** on public or portal routes: the shop and portal queries never select cost, wholesale tiers, minimum prices or batch reservations (tests check the responses and the pages).
- **Guest orders** can only be looked up with the order number *and* the email. The confirmation page uses an httpOnly cookie set at checkout.
- **Bag key:** random, 32 bytes, httpOnly cookie, sent to the API as `X-Cart-Key`.

## 3. How the shop shares stock and money with the rest of LUXORA Hub

```
Shopper's bag ──► POST /store/checkout (one database transaction)
   │  prices and coupon checked again, coupon use counted
   │  shopper: their account, or a guest record
   ▼
SalesOrder (channel WEB_STORE, number LUX-WEB-2026-0001)
   │  SalesService.reserveAndConfirm  ◄── the same method wholesale orders use
   │     locks the stock rows, picks batches FEFO, holds them
   ▼
CONFIRMED ──► staff deliver it (stock leaves: WEB_ORDER_DELIVERY, cost of goods posted)
          ──► staff invoice it: SIMPLIFIED TAX INVOICE
                 Dr receivables (cash on delivery) or customer advances (paid by card)
                 Cr online sales (4010) by brand · Cr output VAT
```

- **One stock pool:** a web order reserves bottles exactly as a wholesale or B2B order does, so the free stock the shop shows is the same number the sales team sees. Tests show a web order taking bottles that a wholesale order then cannot, and a bag that can't be checked out once wholesale took its stock.
- **VAT on web orders:** the shelf price includes VAT. The order stores the amounts without VAT and the VAT taken out (`calcRetailOrder`); a coupon is spread over the lines. The simplified tax invoice keeps the order's exact total and VAT, spreading the VAT over the lines so they add up to the fils (`vatPerLine`).
- **Card payments:** when the provider says a payment went through, the money is posted as the shopper's advance (Dr bank, Cr customer advances 2200). Invoicing the delivered order then uses that advance and the invoice is marked paid.
- **Failed or abandoned card payments:** a failed payment cancels the order, gives the stock back and returns the coupon use; the bag is kept so the shopper can try again.

## 4. Payments and couriers: how real ones plug in

**Payments** sit behind `PaymentProvider` (`apps/api/src/store/payments.ts`):

| Method | Job |
|---|---|
| `createSession(order)` | Start a payment; return the gateway's reference and the page to send the shopper to. |
| `verify(ref, payload)` | Read the gateway's notification and say `CAPTURED` or `FAILED`. A real adapter must check the gateway's signature here. |

Today only `MockPaymentProvider` exists (`PAYMENT_PROVIDER=mock`): it sends the shopper to `/checkout/pay`, a clearly marked test page with "Pay" and "Cancel payment". In production it is switched off unless `ALLOW_MOCK_PAYMENTS=true` is set for a demo: the API still starts, and a card checkout is refused with "choose cash on delivery", so the shop takes cash on delivery only until a real gateway is connected.

To add Stripe, Telr, PayTabs or Network International (Step 8):

1. A class with the same methods, using the gateway's hosted payment page (card details never touch LUXORA's servers, so no PCI scope).
2. Add its name to `PAYMENT_PROVIDER` in `apps/api/src/config/env.ts` and to `paymentProviderFactory`; keys go in environment variables.
3. A public webhook route (e.g. `POST /store/payments/:provider/webhook`) that calls `StoreService.completePayment(ref, payload)`. That method is already safe to call twice (only the first notification changes anything).
4. The web app already follows an absolute `https://` payment address from the API.

**Couriers:** web orders are delivered and invoiced with the existing staff screens and the shipping module (Step 3C). An Aramex, Quiq or Jeebly adapter would create the shipment from the order's `shippingAddress`, store the tracking number, and mark the order delivered from the courier's status updates. That adapter and cash-on-delivery remittance from couriers are Step 8.

## 5. API added in Step 6

All routes start with `/api/v1`. 🔓 = no login needed (rate limited).

**Shop catalogue** 🔓

| Route | Purpose |
|---|---|
| `GET /store/brands` · `GET /store/brands/:slug` | Brands with something on sale |
| `GET /store/filters` | Brands, genders, strengths, families and price range on sale |
| `GET /store/products?q=&brand=&gender=&concentration=&family=&note=&minPrice=&maxPrice=&sort=&page=` | Product cards: from-price, compare-at, sizes, in stock |
| `GET /store/products/:slug` | Product page: sizes with retail price and stock flags, notes pyramid, images, reviews, related |
| `GET /store/sitemap` | Slugs and dates for the sitemap |

**Bag and checkout** 🔓 (header `X-Cart-Key`)

| Route | Purpose |
|---|---|
| `GET /store/cart` | Lines, problems (sold out, not enough), coupon, totals with VAT included |
| `POST /store/cart/items` · `PATCH /store/cart/items/:variantId` · `DELETE …` | Add, change, remove (free stock checked; up to 10 of one item) |
| `POST /store/cart/coupon` · `DELETE /store/cart/coupon` | Retail coupons, using the marketing module's `checkCoupon` (10 tries a minute) |
| `POST /store/checkout` | Place the order (cash on delivery or card); a shopper's token joins it to their account |
| `GET /store/orders/lookup?number=&email=` | One order, both must match |
| `GET /store/payments/mock/:ref` · `POST /store/payments/mock/:ref/complete` | The test gateway |

**Shopper account** (`store:*`)

| Route | Purpose |
|---|---|
| `POST /store/account/signup` 🔓 | New shopper (then sign in with `POST /auth/login`); 5 a minute |
| `GET /store/account` | Profile and saved address |
| `GET /store/account/orders` · `/orders/:number` | My orders |
| `GET /store/account/wishlist` · `POST` · `DELETE /:variantId` | Wishlist |

**B2B portal** (`portal_b2b:*`, own customer only)

| Route | Purpose |
|---|---|
| `GET /portal/b2b/me` | Account, credit available, outstanding, overdue |
| `GET /portal/b2b/brands` · `GET /portal/b2b/catalogue?q=&brandId=&inStock=` | Trade catalogue at their prices with live stock |
| `POST /portal/b2b/quick-order/check` · `/quick-order/csv` | Check SKU / barcode lines or a CSV |
| `GET /portal/b2b/cart` · `POST /cart/lines` · `PATCH /cart/lines/:variantId` · `DELETE /cart/lines/:variantId` · `DELETE /cart` | The order being built (kept in the API, one per portal user) |
| `POST /portal/b2b/orders` | Place it: `B2B_PORTAL` order at their prices, confirmed by `SalesService.confirm` (credit and stock checks); a refused order is removed and the cart kept |
| `GET /portal/b2b/orders` · `/orders/:id` · `POST /orders/:id/reorder` | Orders and re-order |
| `GET /portal/b2b/invoices` · `/invoices/:id` | Invoices |
| `GET /portal/b2b/statement?from=&to=` | Statement (the same logic as the CRM statement, now `customerStatement`) |
| `GET /portal/b2b/price-list.csv` | Their price list |

**Changed:** `invoiceOrder` handles web orders (simplified tax invoice, VAT-inclusive totals, prepaid orders); web deliveries use the `WEB_ORDER_DELIVERY` movement; the staff order page shows the shopper of a web order.

## 6. Running it

```bash
pnpm install
pnpm build                       # shared → db → api → admin → web
pnpm dev:api                     # http://localhost:4000
cp apps/web/.env.example apps/web/.env.local   # API_URL, SITE_URL, ADMIN_URL
pnpm dev:web                     # http://localhost:3000/en
```

| Variable (web) | Use |
|---|---|
| `API_URL` | Where the web server reaches the API (never sent to the browser) |
| `SITE_URL` | Public address for canonical, hreflang and the sitemap |
| `ADMIN_URL` | The staff panel, for the "staff sign in there" link |
| `PUBLIC_CACHE_SECONDS` | How long public catalogue answers are cached (default 30; 0 turns it off) |

| Variable (API) | Use |
|---|---|
| `PAYMENT_PROVIDER` | `mock` until a real gateway is added |
| `ALLOW_MOCK_PAYMENTS` | `true` only for a production demo with the test gateway |

**Accounts:** shoppers sign up on the site. Trade customers and ad clients get their login from staff (Settings → Users, type B2B customer or ad client, linked to the customer or ad client).

**Browser tests:** `pnpm e2e:web` creates its own `luxora_e2e_web` database, seeds it, enters sample data through the API, starts the built API on port 4200 and the web app on 3200, and runs Chromium. It needs Postgres running and `pnpm build` done first. The API tests can use their own database too: `TEST_DATABASE_URL=postgresql://…/luxora_test_web pnpm --filter @luxora/api test`.

## 7. Notes and open points

- **Guest orders and new accounts:** a shopper who signs up later does not see their earlier guest orders. Joining them by email needs email verification first (Step 8); otherwise anyone could read a stranger's orders by signing up with their email.
- **Unpaid card orders** stay reserved until the gateway reports. A worker job that cancels card orders left unpaid for, say, an hour belongs with the real gateway in Step 8.
- **Cash on delivery money:** the invoice is a receivable until the courier pays LUXORA. Recording the courier's remittance against shop invoices (they have no business customer) comes with the courier adapters.
- **Loyalty points and reviews:** the account shows points if any; earning and spending points and writing reviews are not built yet (the tables exist).
- **Landing page file fields** (e.g. a trade licence upload) are left out of the form until file storage exists (Step 8).
- **Bigger catalogues:** the shop sorts by price after one query, which is fine for hundreds of products; for thousands, a stored "from price" per product or a search index (Meilisearch) would replace it.
- **Excel files:** bulk orders take CSV (Excel's "Save as CSV"); reading `.xlsx` directly would need a new library.
- **`next start` and standalone output:** the browser tests use `next start`, which prints a warning with `output: "standalone"`; the Docker image (Step 8) will run `server.js` instead.
- **Ad-client portal** is a read-and-decide portal; paying agency invoices online will use the same payment adapters.

**Next: Step 7.** Seed data: the company, the 16 brands, 30 sample products with photos, sample customers, two ad clients and three campaigns.
