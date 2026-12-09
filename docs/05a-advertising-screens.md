# Step 5A: Advertising screens: LUXORA's own marketing (8A) and the UAE compliance check (8C)

| Part | Contents | Status |
|---|---|---|
| **5A** | **Campaigns with the 6-point check, creatives and AI copy, calendar, messages, offers, landing pages, influencers, ad results** | ✅ Done (this document) |
| 5B | Agency services for outside clients (8B) and the ad-client portal | Next |
| 5C | PDF documents: tax invoice, quotation, agency contract, monthly client report | Later |

**Tests:** 186 in total, plus the text check.

| Suite | Tests |
|---|---|
| Shared | 34 |
| API | 90 |
| Admin unit tests | 21 |
| Browser tests | 40 |

- **New browser tests:** 13, in `apps/admin/e2e/marketing.spec.ts`. They run a whole campaign through the screens.
- **Text check:** Arabic and English both have all 1,490 keys, and every message parses.

---

## 1. Screens

| Screen | What it does |
|---|---|
| **Campaigns** | <ul><li>List with filters (status, LUXORA or client, season)</li><li>New campaign: goal, season, dates, budget, markets, the brands and products shown, budget per channel</li></ul> |
| **Campaign page** | <ul><li>**Progress bar:** Draft → Checked → With the Manager → Approved → Live → Done</li><li>**Actions:** only those allowed now (send for approval, launch, pause, complete, cancel)</li><li>**Headline figures:** spent against budget, revenue and ROAS, impressions and click rate, leads and cost per lead</li><li>**The 6-point UAE check:** each item passed or needs fixing, with the plain reason and what to fix; the two manual confirmations (prices, Arabic copy) are ticked before running it</li><li>**Results:** by channel; entered by hand, imported as a CSV from Meta/TikTok/Google, or by crediting a sale or lead</li><li>**Ad spend:** recorded once approved, posted to the accounts</li><li>**Linked items:** designs, influencers, offers and landing pages</li><li>**Tracking links:** short links with clicks counted</li><li>**Editing:** while in draft; saving means the check must run again</li></ul> |
| **Creatives** | <ul><li>Gallery with picture, status and version</li><li>Design page: the picture, the English and Arabic copy side by side (each in its own direction), history of approvals and comments</li><li>Send for review, new version, archive</li></ul> |
| **AI copy assistant** | <ul><li>Choose tone (Luxury, Ramadan & Eid, National Day, Valentine's, DSF, White Friday, B2B), product, audience and offer</li><li>Get three English and three Arabic drafts</li><li>"Use this" opens a new design already filled in and marked as AI-written</li></ul> |
| **Content calendar** | <ul><li>Month grid (Monday first) with the UAE shopping seasons shaded</li><li>Plan items and change their status</li><li>Schedule posts (approved designs on approved campaigns only), mark them published</li><li>Social accounts</li><li>The seasons list, where the Manager corrects Ramadan and Eid dates when the moon sighting is announced</li></ul> |
| **Messages** | <ul><li>Broadcasts by email, WhatsApp and SMS</li><li>Audiences, each showing how many people every channel can reach and why others are skipped (no consent, no address, opted out)</li><li>Templates (WhatsApp needs a Meta-approved template name)</li><li>Do-not-contact list</li></ul> |
| **Offers & coupons** | <ul><li>Promotions (running / not now / off)</li><li>Make one code or a batch (e.g. one per influencer); the new codes are shown to copy</li><li>Coupon checker that answers exactly as checkout will</li></ul> |
| **Landing pages** | <ul><li>Builder with sections and form questions, starting from a ready layout</li><li>Preview (in Arabic right to left)</li><li>Publish (only for an approved campaign)</li><li>Views, enquiries and conversion</li><li>Each enquiry is also a CRM lead credited to the campaign</li><li>Tracking pixels (Meta, Google, TikTok, Snap)</li></ul> |
| **Influencers** | <ul><li>List with permit status and permits expiring within 30 days</li><li>Profile with followers, cost to LUXORA (fees plus gifts at cost), revenue and ROAS</li><li>Deals through every step: propose → Manager approves → content in → published (post links) → fee paid</li><li>Results per deal</li><li>Gifts sent from stock</li><li>Nobody without a valid UAE Media Council permit can be booked</li></ul> |
| **Ad results** | <ul><li>Every campaign in a period, best ROAS first</li><li>Totals, and spend and revenue by campaign as bar charts (each with a table view)</li><li>LUXORA's own campaigns or agency clients'</li></ul> |

## 2. Tested end to end (`marketing.spec.ts`)

1. **The check fails.** A new National Day campaign for Amouage Interlude fails on three points: no logo permission, no supplier invoice, no Media Council licence. Each problem is named.
2. **The fixes pass.** The logo permission is ticked on the brand, the supplier invoice is attached to the batch and the licence is added to the document vault. The check then passes, it goes to the Manager, is approved and launched.
3. **AI copy becomes a design.** The assistant writes English and Arabic copy for the product with the offer; "Use this" fills a new design, which is sent for review and approved.
4. **Results add up.** Spend of AED 1,200 shows as 24% of the AED 5,000 budget, and a Meta CSV gives 40,000 impressions and a 2.00% click rate.
5. **A landing page brings a lead.** The page is built from the starter layout and published. A visitor's enquiry appears on the page and as a CRM lead.
6. **The coupon works.** Coupon UAE55 at 15% takes AED 172.50 off AED 1,150 and is refused under the AED 500 minimum.
7. **Influencers need a permit.** An influencer without a permit can't be booked; once the permit is added, the deal is approved.
8. **Languages and phones.** The calendar works in English and in Arabic (عيد الاتحاد). Four screens have no sideways scroll on a phone.

## 3. Fixed along the way

- **Line items lost their content:** line items with nested values (landing page sections) lost their text when saved. Defaults are now read by path.
- **Checker tools cleared themselves:** the coupon checker and AI assistant cleared themselves after each try. They now keep what was typed.
- **Messages that could break a page:** a message containing `{{customerName}}` would have broken the page it is on. Literal braces are now quoted, and the text check parses every message in both languages, so this can't ship again.
- **Arabic layout of hashtags and broken images:** hashtags in Arabic layout, and broken image links, now display cleanly.

## 4. Notes

- **Sending is queued until Step 8.** Posts, emails, WhatsApp and SMS sit in the queue until the providers (Meta, TikTok, email and WhatsApp services) are connected. Until then, mark a post published by hand.
- **Media is linked, not uploaded.** Images and videos are added as links; direct upload comes with file storage in Step 8.
- **Public pages come in Step 6.** Landing pages and short links run on the public site (`luxora.ae/lp/…`, `luxora.ae/go/…`). The API already serves them; the website pages that show them are built in Step 6, and the admin previews the page meanwhile.
- **Data stays in its original language.** Text from the records (approval titles, the AI's use of an offer typed in English) appears as entered.
