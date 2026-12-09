# Step 4B: The module screens

| Part | Contents | Status |
|---|---|---|
| 4A | Sign-in, English/Arabic layout, Manager dashboard, approvals | ✅ Done |
| **4B** | **Screens for catalogue, inventory, purchasing, sales & CRM, finance, VAT, reports, documents, shipping, HR and settings** | ✅ Done (this document) |

The advertising screens (campaigns, creatives, influencers, agency, client portal) are Step 5.

**Tests:** 186 in total.

| Suite | Tests |
|---|---|
| Shared | 34 |
| API | 90 |
| Admin unit tests (11 new, for the form builder and registry) | 19 |
| Browser tests | 27 |

- **Text check:** a separate check confirms Arabic and English both have all 1,026 text keys.
- **New browser tests:** 12, in `apps/admin/e2e/modules.spec.ts`. They drive whole business flows through the real screens and check each result on the next screen.

---

## 1. What each module has

| Module | Screens |
|---|---|
| **Catalogue** | <ul><li>Products: search; filter by brand, type and active</li><li>New product with its sizes</li><li>Product page with every size's prices, editing and adding sizes</li><li>Brands, including the logo-permission flag used by the ad compliance check</li><li>Price lists: a new list, or replacing its prices, goes to the Manager</li></ul> |
| **Inventory** | <ul><li>Stock: on hand, reserved and available; filter by warehouse, brand and low stock</li><li>Per-size page: batches with expiry and proof of origin, movement history</li><li>Adjust stock (approval needed) and move it between warehouses</li><li>Expiring batches (30/90/180/365 days)</li><li>All movements</li><li>Opening stock</li><li>Stock count with a blind count sheet; differences go to the Manager</li><li>Warehouses</li></ul> |
| **Purchasing** | <ul><li>Purchase orders: create, submit (over AED 20,000 goes to the Manager), mark sent, cancel</li><li>Receive goods on the order page: batch number, expiry, and extra costs (freight, duty, clearing), giving the true landed cost per bottle</li><li>Goods receipt page</li><li>Suppliers</li><li>Supplier bills</li></ul> |
| **Sales** | <ul><li>Orders: create (price filled from the customer's list or tier), confirm (credit and stock checks), deliver everything or part, create the tax invoice, cancel</li><li>Quotations: send (below-minimum prices go to the Manager), accept, turn into an order</li><li>Invoices: overdue filter, record a payment, ask for a credit note (with return to stock)</li><li>Commissions by month</li></ul> |
| **Customers (CRM)** | <ul><li>Customers: filter by type and status</li><li>New customer (credit limit goes for approval)</li><li>Customer page: what they owe, open orders, credit available, details, contacts, statement with running balance, activities, credit change, edit</li><li>Leads: pipeline by stage, change stage, turn into a customer</li><li>My activities and follow-ups</li></ul> |
| **Finance** | <ul><li>Payments: receive from a customer (applied to oldest invoices), pay a supplier against chosen bills</li><li>Receivables and payables by how late (not due, 1–30, 31–60, 61–90, 90+ days)</li><li>Post-dated cheques: deposit on or after the date, cleared, bounced</li><li>Expenses (net and VAT kept apart so VAT can be reclaimed)</li><li>Journal: every posting; reverse, or a manual entry that must balance</li><li>Chart of accounts and bank accounts</li></ul> |
| **VAT** | <ul><li>The FTA VAT201 return for any period: boxes 1a–1g by emirate, then zero-rated, exempt, imports, expenses, and what is due or refundable</li><li>Prepare and save a return; mark it filed with the FTA reference</li></ul> |
| **Reports** | Profit & loss, balance sheet, trial balance, profit by brand and sales summary, each with its own dates. Links to receivables and VAT. |
| **Documents & licences** | <ul><li>Company licences panel: valid, expiring, expired, missing</li><li>All documents, with filters</li><li>New document</li><li>Document page with renewal: the new expiry date restarts the alerts</li><li>Send expiry alerts now</li><li>Licences can't be deleted</li></ul> |
| **Shipping** | <ul><li>Shipments: create from an order</li><li>Tracking updates, offering only the allowed next steps</li><li>Attach the airway bill or bill of lading</li><li>Export pack for non-UAE orders: exporter, consignee, packing list with batch, expiry, origin and HS code</li><li>Export invoices still missing proof of export, with the VAT at risk</li></ul> |
| **HR & payroll** | <ul><li>Employees: new, edit, detail with leave and payslips</li><li>Leave: staff ask for their own; HR decides</li><li>Payroll: run a month, see payslips, pay from a bank account, download the WPS .SIF file</li><li>Expiring visas, Emirates IDs and passports</li></ul> |
| **Settings** | <ul><li>Staff users: new, edit role, suspend, set signatory, reset password</li><li>WPS employer codes</li><li>Every other setting as JSON</li><li>Audit log</li></ul> |

Every list has search and filters that live in the web address, so a filtered list can be bookmarked or shared. Every list also has paging. On phones, tables turn into stacked cards, and line-item tables scroll inside their own box.

## 2. How the screens are built (for the developers)

**Forms are data.** `apps/admin/src/lib/forms/modules/*.ts` describes every form and action button: the API call and each field (type, required, choices, help text).

- **One renderer** (`components/forms/Form.tsx`) draws all of them, including line items (order lines, receipt lines, journal lines).
- **One server action** (`lib/forms/actions.ts`) sends them.
- **The result:** every form behaves the same way:
  - labels and help in both languages, with required marks
  - money fields marked AED
  - the API's error shown next to the field it belongs to, plus a summary
  - what was typed kept after a failed save (React otherwise clears the form)
  - a "Saved" message, or a jump to the new record

**Security of the forms:**

- The browser sends only the form's name and the record id. The server looks up the API call in the registry, so a page can't be tampered with to call any other API route.
- Only declared fields are sent; anything else posted is ignored.
- Record ids are checked to be plain ids before they go into a path (no `../`).
- Passwords are never sent back to the page.
- The API still checks every permission itself.
- Unit tests cover all of these points.

**Lists and details** use shared pieces (`components/list.tsx`, `components/detail.tsx`): table, toolbar, pager, sub-menu, status pill and detail grid.

- Status values are translated, and each carries a symbol as well as a colour.
- A page the user may not open shows "page not found" rather than an error.
- **Downloads** (the WPS file) go through the admin server with the user's own login, never a token in the browser.

## 3. Fixed along the way

Found by the new tests or by checking the screens on a phone:

1. **Failed saves cleared the form:** after a failed save, everything typed was lost. Fixed: the form keeps what was typed.
2. **Mislinked labels:** the same form shown twice on a page (e.g. one edit form per brand) linked labels to the wrong field. Fixed: field ids are now unique per form.
3. **Payment amounts with commas:** an amount copied into an invoice allocation kept its comma ("3,276.00") and would have been rejected. Fixed.
4. **Phones scrolled sideways:** wide line tables made form pages scroll sideways. Fixed, with a phone test for five form pages in both languages.
5. **Pages without permission crashed:** opening a page without permission showed an error. It now shows "page not found".
6. **Wrong payment status on orders:** wholesale orders showed "Unpaid" even when their invoice was paid. That status now shows only on online-store orders, where it applies.

## 4. Notes

- **Document files:** files are linked by address, e.g. on the company drive. Direct upload comes with file storage (MinIO / S3) in Step 8.
- **Printable PDFs:** invoices, quotations, delivery notes and the export pack show on screen. The PDFs with the signatory's name and stamp are built in Step 5.
- **Missing API endpoints:** a few records have no list or single-record endpoint in the API (stock counts, goods receipts, single users). The screens reach them from the record they belong to.

**Next: Step 5.** The advertising module in full: campaigns, compliance checklist, creatives and AI copy, calendar, broadcasts, promotions, landing pages, influencers, agency clients and media budgets, the ad-client portal, and the PDF reports and invoices.
