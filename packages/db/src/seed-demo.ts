/**
 * Demo data for LUXORA Hub (Step 7): a realistic month of trading so every screen and the
 * Manager's dashboard has something to show.
 *
 * HOW IT WORKS
 * - Plain reference data (brands, products, variants, suppliers, users, influencers,
 *   documents) is written straight to the database with Prisma.
 * - Anything that moves stock or money, needs a document number or goes through an
 *   approval (opening stock, purchases, customers with credit, sales orders, invoices,
 *   payments, campaigns, the agency client's contract and media budget...) is done by
 *   calling the running API over HTTP, logged in as the Manager or as the right member of
 *   staff. That way the journal entries, stock movements, approvals and audit log are made
 *   by the real business rules, never copied by hand.
 *
 * SAFE TO RUN TWICE
 * Every item is looked up first (by SKU, company name, a "[demo:…]" marker in the notes,
 * a payment reference…) and only created when missing. Multi-step flows pick up where they
 * stopped, so a run that failed half way can simply be run again.
 *
 * NEEDS
 * - the core seed (`pnpm db:seed`) and the API running against the SAME database;
 * - MANAGER_EMAIL / MANAGER_PASSWORD (the Manager's login from the core seed);
 * - DEMO_API_URL (default http://localhost:4000/api/v1).
 *
 * It refuses to run when NODE_ENV=production unless `--force` is given.
 */
import * as argon2 from "argon2";
import { PrismaClient } from "@prisma/client";
import { ApiError, Credentials, DemoApi } from "./demo/api-client";
import { DEMO_BRANDS, DEMO_FAMILIES, DEMO_NOTES, DEMO_PRODUCTS, demoBarcode, priceLadder, slugify } from "./demo/catalogue";

/** Demo logins. Change every one of them before real data goes in (see docs/07-demo-data.md). */
export const DEMO_PASSWORDS = {
  staff: "Demo-Staff-2026!",
  b2bPortal: "Demo-B2B-2026!",
  clientPortal: "Demo-Client-2026!",
  shop: "Demo-Shop-2026!",
};

export const DEMO_STAFF = [
  { key: "sales", email: "sales@luxora.ae", fullName: "Sara Khan", title: "Sales Executive", roleKey: "SALES", employee: { position: "Sales Executive", department: "Sales", nationality: "Indian", basicSalaryAed: "7000", allowancesAed: "2500", commissionPct: 2 } },
  { key: "warehouse", email: "warehouse@luxora.ae", fullName: "Wasim Ahmed", title: "Warehouse Supervisor", roleKey: "WAREHOUSE", employee: { position: "Warehouse Supervisor", department: "Operations", nationality: "Pakistani", basicSalaryAed: "4500", allowancesAed: "1500", commissionPct: 0 } },
  { key: "accounts", email: "accounts@luxora.ae", fullName: "Asha Menon", title: "Accountant", roleKey: "ACCOUNTANT", employee: { position: "Accountant", department: "Finance", nationality: "Indian", basicSalaryAed: "8000", allowancesAed: "2000", commissionPct: 0 } },
  { key: "marketing", email: "marketing@luxora.ae", fullName: "Maya Haddad", title: "Marketing Manager", roleKey: "MARKETING", employee: { position: "Marketing Manager", department: "Marketing", nationality: "Lebanese", basicSalaryAed: "9000", allowancesAed: "3000", commissionPct: 0 } },
] as const;

type StaffKey = (typeof DEMO_STAFF)[number]["key"];

export const DEMO_B2B_LOGIN = { email: "buyer@oudalkhaleej.example", customer: "Oud Al Khaleej Perfumes LLC" };
export const DEMO_CLIENT_LOGINS = [
  { email: "owner@velvetrose.example", client: "Velvet Rose Beauty Salon LLC", fullName: "Rania Saleh" },
  { email: "marketing@shopnest.example", client: "Shopnest Beauty Online FZ-LLC", fullName: "Daniel Okafor" },
];
export const DEMO_SHOP_LOGIN = { email: "fatima.r@example.com" };

export interface SeedDemoOptions {
  /** e.g. http://localhost:4000/api/v1 */
  apiUrl: string;
  managerEmail: string;
  managerPassword: string;
  log?: (msg: string) => void;
}

export interface SeedDemoResult {
  apiCalls: number;
  counts: { brands: number; products: number; variants: number; customers: number; adClients: number; campaigns: number; invoices: number };
}

const DAY = 86_400_000;
/** Dubai calendar date, `offset` days from today, as YYYY-MM-DD. */
const dubaiDate = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date(Date.now() + offset * DAY));
const dubaiPeriod = () => dubaiDate().slice(0, 7);
const marker = (key: string) => `[demo:${key}]`;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

class Seeder {
  readonly api: DemoApi;
  private readonly log: (msg: string) => void;
  private readonly who: Record<"manager" | StaffKey, Credentials>;
  private managerId = "";
  private bankId = "";
  private warehouseId = "";
  private readonly variant = new Map<string, { id: string; costAed: string }>();
  private readonly product = new Map<string, string>();
  private readonly brand = new Map<string, string>();
  private readonly staffId = new Map<StaffKey, string>();
  private readonly customer = new Map<string, string>();
  private readonly supplier = new Map<string, string>();
  private readonly influencer = new Map<string, string>();
  private readonly adClient = new Map<string, string>();
  private readonly campaign = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly opts: SeedDemoOptions,
  ) {
    this.log = opts.log ?? ((m) => console.log(m));
    this.who = {
      manager: { email: opts.managerEmail, password: opts.managerPassword },
      ...(Object.fromEntries(DEMO_STAFF.map((s) => [s.key, { email: s.email, password: DEMO_PASSWORDS.staff }])) as Record<StaffKey, Credentials>),
    };
    // The API must be using the same database as this script; check it on the first login.
    this.api = new DemoApi(opts.apiUrl, async (email, me) => {
      const local = await prisma.user.findUnique({ where: { email } });
      if (!local || local.id !== me.id) {
        throw new Error(`The API at ${opts.apiUrl} is not using the same database as this seed (user ${email} differs). Point DATABASE_URL and the API at the same database.`);
      }
    });
  }

  private as<T = Any>(who: "manager" | StaffKey | Credentials, method: "GET" | "POST" | "PATCH", path: string, body?: Record<string, unknown> | unknown[]): Promise<T> {
    return this.api.as<T>(typeof who === "string" ? this.who[who] : who, method, path, body);
  }

  /** Approve a pending request as the Manager (used where a member of staff made the request). */
  private async approve(entityType: string, entityId: string) {
    const req = await this.prisma.approvalRequest.findFirst({ where: { entityType, entityId, status: "PENDING" } });
    if (req) await this.as("manager", "POST", `/approvals/${req.id}/approve`, { note: "Approved (demo data)" });
  }

  async run(): Promise<SeedDemoResult> {
    const manager = await this.prisma.user.findUnique({ where: { email: this.opts.managerEmail } });
    if (!manager) throw new Error(`No Manager account ${this.opts.managerEmail}: run the core seed (pnpm db:seed) first.`);
    this.managerId = manager.id;
    this.bankId = (await this.prisma.bankAccount.findFirstOrThrow({ where: { account: { code: "1010" } } })).id;
    this.warehouseId = (await this.prisma.warehouse.findUniqueOrThrow({ where: { code: "DXB-DEIRA" } })).id;
    await this.api.health();

    await this.staff();
    await this.catalogue();
    await this.suppliers();
    await this.openingBalances();
    await this.openingStock();
    await this.purchases();
    await this.customers();
    await this.portalAndShopLogins();
    await this.documents();
    await this.influencers();
    await this.liveCampaign();
    await this.draftCampaign();
    await this.sales();
    await this.agency();
    await this.expenses();
    await this.crm();
    await this.waitingForTheManager();

    const [brands, products, variants, customers, adClients, campaigns, invoices] = await Promise.all([
      this.prisma.brand.count(),
      this.prisma.product.count(),
      this.prisma.productVariant.count(),
      this.prisma.customer.count(),
      this.prisma.adClient.count(),
      this.prisma.campaign.count(),
      this.prisma.invoice.count(),
    ]);
    return { apiCalls: this.api.calls, counts: { brands, products, variants, customers, adClients, campaigns, invoices } };
  }

  // ------------------------------------------------------------------ staff
  private async staff() {
    const hash = await argon2.hash(DEMO_PASSWORDS.staff);
    for (const s of DEMO_STAFF) {
      const role = await this.prisma.role.findUniqueOrThrow({ where: { key: s.roleKey } });
      const user = await this.prisma.user.upsert({
        where: { email: s.email },
        update: {},
        create: { type: "STAFF", email: s.email, fullName: s.fullName, title: s.title, roleId: role.id, passwordHash: hash },
      });
      this.staffId.set(s.key, user.id);
      if (!(await this.prisma.employee.findUnique({ where: { userId: user.id } }))) {
        await this.as("manager", "POST", "/hr/employees", { userId: user.id, fullName: s.fullName, joinDate: "2025-11-01", ...s.employee });
      }
    }
    this.log("  staff: 4 users with employee records");
  }

  // ------------------------------------------------------------------ catalogue
  private async catalogue() {
    const families = new Map<string, string>();
    for (const f of DEMO_FAMILIES) {
      const row = await this.prisma.fragranceFamily.upsert({ where: { nameEn: f.nameEn }, update: {}, create: f });
      families.set(f.nameEn, row.id);
    }
    const notes = new Map<string, string>();
    for (const [nameEn, nameAr] of Object.entries(DEMO_NOTES)) {
      const row = await this.prisma.note.upsert({ where: { nameEn }, update: {}, create: { nameEn, nameAr } });
      notes.set(nameEn, row.id);
    }
    for (const b of DEMO_BRANDS) {
      const { key, ...data } = b;
      const row = await this.prisma.brand.upsert({ where: { name: b.name }, update: {}, create: { ...data, slug: slugify(b.name) } });
      this.brand.set(key, row.id);
    }

    let barcode = 1;
    for (const p of DEMO_PRODUCTS) {
      const brand = DEMO_BRANDS.find((b) => b.key === p.brand)!;
      const slug = slugify(`${brand.name} ${p.nameEn} ${p.concentration}`);
      const conc = p.concentration === "EXTRAIT" ? "Extrait de Parfum" : p.concentration === "EDT" ? "Eau de Toilette" : "Eau de Parfum";
      const concAr = p.concentration === "EXTRAIT" ? "خلاصة عطر" : p.concentration === "EDT" ? "أو دو تواليت" : "أو دو بارفان";
      const forWhom = { MEN: "for men", WOMEN: "for women", UNISEX: "for everyone" }[p.gender];
      const forWhomAr = { MEN: "للرجال", WOMEN: "للنساء", UNISEX: "للجنسين" }[p.gender];
      const allNotes = [...p.notes.top, ...p.notes.heart, ...p.notes.base];
      const product = await this.prisma.product.upsert({
        where: { slug },
        update: {},
        create: {
          slug,
          brandId: this.brand.get(p.brand)!,
          kind: "FRAGRANCE",
          nameEn: p.nameEn,
          nameAr: p.nameAr,
          gender: p.gender,
          concentration: p.concentration,
          fragranceFamilyId: families.get(p.family),
          launchYear: p.launchYear,
          descriptionEn: `${p.nameEn} by ${brand.name}: ${conc} ${forWhom}, with notes of ${allNotes.slice(0, -1).join(", ").toLowerCase()} and ${allNotes.at(-1)!.toLowerCase()}.`,
          descriptionAr: `${p.nameAr} من ${brand.name}: ${concAr} ${forWhomAr}، بنفحات من ${allNotes.map((n) => DEMO_NOTES[n]).join(" و")}.`,
          isPublishedOnline: true,
          isPublishedB2b: true,
          seoTitleEn: `${brand.name} ${p.nameEn} ${p.concentration} ${p.sizeMl} ml | LUXORA`,
          notes: {
            create: (["top", "heart", "base"] as const).flatMap((layer) => p.notes[layer].map((n) => ({ noteId: notes.get(n)!, layer: layer.toUpperCase() as "TOP" | "HEART" | "BASE" }))),
          },
        },
      });
      this.product.set(p.code, product.id);

      const variants = [{ tester: false }, ...(p.tester ? [{ tester: true }] : [])];
      for (const v of variants) {
        const sku = `${p.code}-${p.sizeMl}${v.tester ? "-T" : ""}`;
        const prices = priceLadder(p.retailAed, v.tester);
        const row = await this.prisma.productVariant.upsert({
          where: { sku },
          update: {},
          create: {
            productId: product.id,
            sku,
            barcode: demoBarcode(barcode),
            sizeMl: p.sizeMl,
            packType: v.tester ? "TESTER" : "RETAIL_BOX",
            isSealed: !v.tester,
            hsCode: "3303.00.10",
            weightGrams: Math.round(p.sizeMl * 3.2 + 180),
            originCountryCode: brand.originCountryCode,
            reorderLevel: v.tester ? 2 : 6,
            reorderQty: v.tester ? 6 : 24,
            ...prices,
            compareAtPriceAed: v.tester ? null : Math.round(p.retailAed * 1.1),
          },
        });
        barcode++;
        this.variant.set(sku, { id: row.id, costAed: row.costAed.toString() });
      }
    }
    this.log(`  catalogue: ${DEMO_BRANDS.length} brands, ${DEMO_PRODUCTS.length} products, ${this.variant.size} variants`);
  }

  private v(sku: string) {
    const v = this.variant.get(sku);
    if (!v) throw new Error(`Unknown demo SKU ${sku}`);
    return v.id;
  }

  // ------------------------------------------------------------------ suppliers
  private async suppliers() {
    const list = [
      { code: "RIVIERA-FR", name: "Riviera Fragrance Distribution SARL", countryCode: "FR", currencyCode: "EUR", paymentTermsDays: 30, contactName: "Claire Dubois", email: "export@riviera-fragrance.example", address: "Grasse, France", notes: "Main source for French niche houses (demo supplier)." },
      { code: "LONDON-NICHE", name: "London Niche Supply Ltd", countryCode: "GB", currencyCode: "GBP", paymentTermsDays: 30, contactName: "Oliver Grant", email: "trade@londonniche.example", address: "London, United Kingdom", notes: "British houses: Penhaligon's, Creed (demo supplier)." },
      { code: "GULF-LUXURY", name: "Gulf Luxury Brands Distribution LLC", countryCode: "AE", currencyCode: "AED", paymentTermsDays: 30, contactName: "Imran Qureshi", email: "sales@gulfluxury.example", phone: "+971 4 000 0201", trn: "100200000000003", address: "Jebel Ali Free Zone, Dubai", notes: "Local distributor for designer brands (demo supplier)." },
      { code: "DEIRA-FREIGHT", name: "Deira Freight & Clearing LLC", countryCode: "AE", currencyCode: "AED", paymentTermsDays: 15, contactName: "Ravi Nair", email: "ops@deirafreight.example", phone: "+971 4 000 0202", trn: "100200000000011", address: "Al Ras, Deira, Dubai", notes: "Freight forwarder and customs clearing agent (demo supplier)." },
    ];
    for (const s of list) {
      const row = await this.prisma.supplier.upsert({ where: { code: s.code }, update: {}, create: s });
      this.supplier.set(s.code, row.id);
    }
    const w = await this.prisma.warehouse.upsert({
      where: { code: "SHJ-3PL" },
      update: {},
      create: { code: "SHJ-3PL", name: "Sharjah third-party storage", type: "THIRD_PARTY", address: "Industrial Area 6, Sharjah", emirate: "Sharjah" },
    });
    void w;
    this.log("  suppliers: 4, plus a third-party warehouse");
  }

  // ------------------------------------------------------------------ money in the bank
  private async openingBalances() {
    const memo = `Share capital paid into the bank ${marker("CAPITAL")}`;
    if (await this.prisma.journalEntry.findFirst({ where: { memo } })) return;
    await this.as("manager", "POST", "/finance/journals", {
      date: dubaiDate(-30),
      memo,
      lines: [
        { account: "1010", debit: "750000", description: "Capital paid in" },
        { account: "3000", credit: "750000", description: "Share capital" },
      ],
    });
    this.log("  finance: opening capital AED 750,000 in the bank");
  }

  // ------------------------------------------------------------------ opening stock
  /** How many of each SKU to start with (default 24 boxed, 6 testers). */
  private static readonly OPENING_QTY: Record<string, number> = {
    "DIO-SAU-100": 60, "CHA-BDC-100": 36, "PDM-LAY-125": 36, "CRE-AVE-100": 30, "TF-OUW-100": 30,
    "HER-TWI-85": 5, "LV-OMN-100": 3, // at or below the reorder level: shows the low-stock alert
  };

  private async openingStock() {
    const lines: Record<string, unknown>[] = [];
    let i = 0;
    for (const [sku, v] of this.variant) {
      i++;
      const tester = sku.endsWith("-T");
      const batchNo = `${sku.replace(/-/g, "").slice(0, 8)}-OB${tester ? "T" : "1"}`;
      if (await this.prisma.batch.findFirst({ where: { variantId: v.id, batchNo } })) continue;
      // One tester batch expires soon so the "expiring batches" alert has something to show.
      const expiresOn = sku === "EXN-FLN-100-T" ? dubaiDate(75) : `${2028 + (i % 3)}-${String((i % 12) + 1).padStart(2, "0")}-28`;
      lines.push({ variantId: v.id, warehouseId: this.warehouseId, batchNo, quantity: Seeder.OPENING_QTY[sku] ?? (tester ? 6 : 24), unitCostAed: v.costAed, expiresOn });
    }
    if (lines.length) {
      await this.as("manager", "POST", "/inventory/opening-stock", { lines });
      this.log(`  stock: opening stock for ${lines.length} variants in the Deira warehouse`);
    }

    // Supplier invoices as proof that the stock is original (used by the ad compliance check).
    // Louis Vuitton and Hermès are left without one, so the check has something to catch.
    const batches = await this.prisma.batch.findMany({
      where: { batchNo: { contains: "-OB" }, documents: { none: { type: "SUPPLIER_INVOICE" } } },
      include: { variant: { select: { sku: true } } },
    });
    let n = 0;
    for (const b of batches) {
      if (b.variant.sku.startsWith("LV-") || b.variant.sku.startsWith("HER-")) continue;
      const supplier = b.variant.sku.startsWith("CHA-") || b.variant.sku.startsWith("DIO-") || b.variant.sku.startsWith("TF-") ? "Gulf Luxury Brands Distribution LLC" : "Riviera Fragrance Distribution SARL";
      await this.prisma.$transaction([
        this.prisma.document.create({
          data: { type: "SUPPLIER_INVOICE", title: `Supplier invoice for batch ${b.batchNo}`, number: `INV-${b.batchNo}`, issuer: supplier, issuedOn: new Date(dubaiDate(-45)), fileUrl: "pending-upload", batchId: b.id, uploadedById: this.managerId },
        }),
        this.prisma.batch.update({ where: { id: b.id }, data: { authenticityVerified: true } }),
      ]);
      n++;
    }
    if (n) this.log(`  stock: supplier invoices attached to ${n} batches`);
  }

  // ------------------------------------------------------------------ purchasing
  private async purchases() {
    // A. Import from France in euros (AED 24,480): above AED 20,000, so it needs the Manager's approval
    //    (he raises it himself, so it is approved at once and recorded as such).
    await this.purchase({
      key: "PO-RIVIERA",
      supplier: "RIVIERA-FR",
      currencyCode: "EUR",
      exchangeRate: "4.0",
      lines: [
        { sku: "INI-OFG-90", quantity: 24, unitPrice: 135, batchNo: "OFG-2611A", expiresOn: "2030-10-31" },
        { sku: "PDM-LAY-125", quantity: 24, unitPrice: 120, batchNo: "LAY-2611B", expiresOn: "2030-09-30" },
      ],
      landedCosts: [
        { type: "FREIGHT", amountAed: "900", method: "BY_QUANTITY", reference: "AWB 176-55120934" },
        { type: "CUSTOMS_DUTY", amountAed: "1224", reference: "Dubai Customs declaration 101-26-0871" },
      ],
      bill: { supplierRef: "RFD-2026-1142", subtotal: "6120", pay: false },
      freightBill: { supplier: "DEIRA-FREIGHT", supplierRef: "DFC-26-3307", subtotal: "900", vatAmount: "45" },
      dutyAed: "1224",
    });
    // B. Local purchase in dirhams with 5% VAT, paid in full.
    await this.purchase({
      key: "PO-GULF",
      supplier: "GULF-LUXURY",
      currencyCode: "AED",
      exchangeRate: "1",
      lines: [
        { sku: "TF-OUW-100", quantity: 12, unitPrice: 490, batchNo: "TFOW-2612", expiresOn: "2030-06-30" },
        { sku: "TF-TOV-100", quantity: 12, unitPrice: 490, batchNo: "TFTV-2612", expiresOn: "2030-06-30" },
        { sku: "DIO-SAU-100", quantity: 24, unitPrice: 225, batchNo: "SAU-2612", expiresOn: "2029-12-31" },
      ],
      landedCosts: [],
      bill: { supplierRef: "GLB-INV-88412", subtotal: "17160", vatAmount: "858", pay: true },
    });
    // C. A draft order to London, not sent yet.
    const notes = `Restock of British houses for Valentine's ${marker("PO-LONDON")}`;
    if (!(await this.prisma.purchaseOrder.findFirst({ where: { notes } }))) {
      await this.as("accounts", "POST", "/purchasing/orders", {
        supplierId: this.supplier.get("LONDON-NICHE"),
        currencyCode: "GBP",
        exchangeRate: "4.66",
        notes,
        lines: [
          { variantId: this.v("PEN-HAL-100"), quantity: 12, unitPrice: 112 },
          { variantId: this.v("PEN-TLG-75"), quantity: 12, unitPrice: 102 },
        ],
      });
    }
    this.log("  purchasing: import PO received with landed costs, local PO paid, draft PO to London");
  }

  private async purchase(p: {
    key: string;
    supplier: string;
    currencyCode: string;
    exchangeRate: string;
    lines: { sku: string; quantity: number; unitPrice: number; batchNo: string; expiresOn: string }[];
    landedCosts: Record<string, string>[];
    bill: { supplierRef: string; subtotal: string; vatAmount?: string; pay: boolean };
    freightBill?: { supplier: string; supplierRef: string; subtotal: string; vatAmount: string };
    dutyAed?: string;
  }) {
    const supplierId = this.supplier.get(p.supplier)!;
    const notes = `Demo purchase ${marker(p.key)}`;
    let po = await this.prisma.purchaseOrder.findFirst({ where: { notes } });
    if (!po) {
      const created = await this.as("manager", "POST", "/purchasing/orders", {
        supplierId,
        currencyCode: p.currencyCode,
        exchangeRate: p.exchangeRate,
        expectedOn: dubaiDate(-10),
        notes,
        lines: p.lines.map((l) => ({ variantId: this.v(l.sku), quantity: l.quantity, unitPrice: l.unitPrice })),
      });
      po = await this.prisma.purchaseOrder.findUniqueOrThrow({ where: { id: created.id } });
    }
    if (po.status === "DRAFT") po = await this.as("manager", "POST", `/purchasing/orders/${po.id}/submit`);
    if (po!.status === "APPROVED") po = await this.as("manager", "POST", `/purchasing/orders/${po!.id}/send`);
    const poId = po!.id;

    if (!(await this.prisma.goodsReceipt.findFirst({ where: { purchaseOrderId: poId } }))) {
      await this.as("warehouse", "POST", "/purchasing/receipts", {
        purchaseOrderId: poId,
        supplierId,
        warehouseId: this.warehouseId,
        receivedOn: dubaiDate(-8),
        lines: p.lines.map((l) => ({ variantId: this.v(l.sku), batchNo: l.batchNo, expiresOn: l.expiresOn, quantity: l.quantity, unitPrice: l.unitPrice })),
        landedCosts: p.landedCosts,
      });
    }
    // The supplier's invoice proves these batches are original
    const supplier = await this.prisma.supplier.findUniqueOrThrow({ where: { id: supplierId } });
    for (const l of p.lines) {
      const batch = await this.prisma.batch.findFirst({ where: { variantId: this.v(l.sku), batchNo: l.batchNo }, include: { documents: true } });
      if (batch && !batch.documents.some((d) => d.type === "SUPPLIER_INVOICE")) {
        await this.as("manager", "POST", "/documents", { type: "SUPPLIER_INVOICE", title: `${supplier.name} invoice ${p.bill.supplierRef}`, number: p.bill.supplierRef, issuer: supplier.name, issuedOn: dubaiDate(-9), fileUrl: "pending-upload", batchId: batch.id });
      }
    }

    let bill = await this.prisma.supplierBill.findFirst({ where: { supplierRef: p.bill.supplierRef } });
    if (!bill) {
      bill = await this.as("accounts", "POST", "/purchasing/bills", {
        supplierId,
        purchaseOrderId: poId,
        supplierRef: p.bill.supplierRef,
        billDate: dubaiDate(-8),
        currencyCode: p.currencyCode,
        exchangeRate: p.exchangeRate,
        subtotal: p.bill.subtotal,
        vatAmount: p.bill.vatAmount ?? "0",
      });
    }
    if (p.bill.pay) await this.paySupplier(supplierId, bill!.id, `PAY-${p.bill.supplierRef}`);

    if (p.freightBill) {
      const fwdId = this.supplier.get(p.freightBill.supplier)!;
      let fb = await this.prisma.supplierBill.findFirst({ where: { supplierRef: p.freightBill.supplierRef } });
      if (!fb) fb = await this.as("accounts", "POST", "/purchasing/bills", { supplierId: fwdId, supplierRef: p.freightBill.supplierRef, billDate: dubaiDate(-8), subtotal: p.freightBill.subtotal, vatAmount: p.freightBill.vatAmount });
      await this.paySupplier(fwdId, fb!.id, `PAY-${p.freightBill.supplierRef}`);
    }
    if (p.dutyAed) {
      const memo = `Dubai Customs duty for ${p.key} ${marker(`${p.key}-DUTY`)}`;
      if (!(await this.prisma.journalEntry.findFirst({ where: { memo } }))) {
        await this.as("accounts", "POST", "/finance/journals", { date: dubaiDate(-8), memo, lines: [{ account: "2050", debit: p.dutyAed }, { account: "1010", credit: p.dutyAed }] });
      }
    }
  }

  private async paySupplier(supplierId: string, billId: string, reference: string) {
    if (await this.prisma.payment.findFirst({ where: { reference } })) return;
    const bill = await this.prisma.supplierBill.findUniqueOrThrow({ where: { id: billId } });
    const open = bill.total.minus(bill.amountPaid);
    if (open.lte(0)) return;
    await this.as("accounts", "POST", "/finance/payments", {
      direction: "MADE",
      method: "BANK_TRANSFER",
      date: dubaiDate(-5),
      amount: open.toString(),
      currencyCode: bill.currencyCode,
      exchangeRate: bill.exchangeRate.toString(),
      supplierId,
      bankAccountId: this.bankId,
      reference,
      allocations: [{ supplierBillId: billId, amount: open.toString() }],
    });
  }

  // ------------------------------------------------------------------ customers
  static readonly CUSTOMERS = [
    { key: "mansoori", type: "RETAILER", companyName: "Al Mansoori Perfumes Trading LLC", emirate: "Dubai", city: "Dubai", address: "Shop 12, Gold Souk Extension, Deira", contactName: "Khalid Al Mansoori", email: "orders@almansoori.example", phone: "+971 50 000 1001", trn: "100300000000101", tradeLicenceNo: "DED-000101", priceTier: "A", creditLimitAed: "100000", paymentTermsDays: 45, marketingOptIn: true, whatsappOptIn: true },
    { key: "bloom", type: "SALON", companyName: "Bloom Beauty Salon LLC", emirate: "Sharjah", city: "Sharjah", address: "Al Majaz 2, Sharjah", contactName: "Reem Haddad", email: "reem@bloombeauty.example", phone: "+971 50 000 1002", trn: "100300000000102", priceTier: "C", creditLimitAed: "30000", paymentTermsDays: 30, marketingOptIn: true },
    { key: "khaleej", type: "RETAILER", companyName: "Oud Al Khaleej Perfumes LLC", emirate: "Abu Dhabi", city: "Abu Dhabi", address: "Level 1, Al Wahda Mall, Abu Dhabi", contactName: "Saeed Al Dhaheri", email: "buyer@oudalkhaleej.example", phone: "+971 50 000 1003", trn: "100300000000103", priceTier: "B", creditLimitAed: "50000", paymentTermsDays: 30, marketingOptIn: true, whatsappOptIn: true },
    { key: "glow", type: "ONLINE_SELLER", companyName: "Glow & Go Online Store", emirate: "Dubai", city: "Dubai", address: "Dubai CommerCity, Umm Ramool", contactName: "Nadia Farouk", email: "hello@glowandgo.example", phone: "+971 50 000 1004", trn: "100300000000104", priceTier: "B", creditLimitAed: "25000", paymentTermsDays: 30, instagram: "@glowandgo.example" },
    { key: "pearl", type: "SALON", companyName: "Pearl Beauty Lounge", emirate: "Ajman", city: "Ajman", address: "Al Nuaimiya 1, Ajman", contactName: "Huda Karim", email: "pearl@pearlbeauty.example", phone: "+971 50 000 1005", priceTier: "C" },
    { key: "scenthub", type: "DISTRIBUTOR", companyName: "Scent Hub Distribution LLC", emirate: "Ras Al Khaimah", city: "Ras Al Khaimah", address: "Al Nakheel, Ras Al Khaimah", contactName: "Arjun Pillai", email: "purchasing@scenthub.example", phone: "+971 50 000 1006", trn: "100300000000106", priceTier: "A", creditLimitAed: "80000", paymentTermsDays: 60 },
    { key: "corporate", type: "CORPORATE", companyName: "Emirates Corporate Gifts LLC", emirate: "Abu Dhabi", city: "Abu Dhabi", address: "Khalifa City A, Abu Dhabi", contactName: "Mariam Al Ali", email: "gifts@emiratescorporate.example", phone: "+971 50 000 1007", trn: "100300000000107", priceTier: "B", creditLimitAed: "20000", paymentTermsDays: 30 },
    { key: "salmiya", type: "EXPORT_BUYER", companyName: "Al Salmiya Perfumes Co.", countryCode: "KW", city: "Kuwait City", address: "Salem Al Mubarak Street, Salmiya, Kuwait", contactName: "Fahad Al Rashed", email: "import@alsalmiya.example", phone: "+965 0000 1008", priceTier: "EXPORT", currencyCode: "AED" },
  ] as const;

  private async customers() {
    const salesId = this.staffId.get("sales")!;
    for (const c of Seeder.CUSTOMERS) {
      const existing = await this.prisma.customer.findFirst({ where: { companyName: c.companyName } });
      if (existing) {
        this.customer.set(c.key, existing.id);
        continue;
      }
      const { key, ...body } = c;
      // The Manager creates them, so each credit limit is approved at once (with a record).
      const created = await this.as("manager", "POST", "/crm/customers", { ...body, status: "ACTIVE", salespersonId: salesId, notes: `Demo customer ${marker(key)}` });
      this.customer.set(key, created.id);
    }
    this.log(`  customers: ${Seeder.CUSTOMERS.length} B2B customers (one export buyer), with credit limits`);
  }

  private async portalAndShopLogins() {
    // B2B portal login for Oud Al Khaleej
    const b2bRole = await this.prisma.role.findUniqueOrThrow({ where: { key: "B2B_CUSTOMER" } });
    await this.prisma.user.upsert({
      where: { email: DEMO_B2B_LOGIN.email },
      update: {},
      create: { type: "B2B_CUSTOMER", email: DEMO_B2B_LOGIN.email, fullName: "Saeed Al Dhaheri", roleId: b2bRole.id, customerId: this.customer.get("khaleej"), passwordHash: await argon2.hash(DEMO_PASSWORDS.b2bPortal) },
    });

    // Retail shoppers: one with a store account, two guest checkouts
    const retailRole = await this.prisma.role.findUniqueOrThrow({ where: { key: "RETAIL_CUSTOMER" } });
    const shoppers = [
      { firstName: "Fatima", lastName: "Rahman", email: DEMO_SHOP_LOGIN.email, phone: "+971 55 000 2001", marketingOptIn: true, account: true, loyaltyPoints: 120 },
      { firstName: "James", lastName: "Carter", email: "james.c@example.com", phone: "+971 55 000 2002", marketingOptIn: false, account: false, loyaltyPoints: 0 },
      { firstName: "Aisha", lastName: "Al Suwaidi", email: "aisha.s@example.com", phone: "+971 55 000 2003", marketingOptIn: true, account: false, loyaltyPoints: 0 },
    ];
    for (const s of shoppers) {
      if (await this.prisma.retailCustomer.findFirst({ where: { email: s.email } })) continue;
      const { account, ...data } = s;
      const user = account
        ? await this.prisma.user.upsert({
            where: { email: s.email },
            update: {},
            create: { type: "RETAIL_CUSTOMER", email: s.email, fullName: `${s.firstName} ${s.lastName}`, roleId: retailRole.id, passwordHash: await argon2.hash(DEMO_PASSWORDS.shop) },
          })
        : null;
      await this.prisma.retailCustomer.create({ data: { ...data, userId: user?.id, whatsappOptIn: s.marketingOptIn } });
    }
    this.log("  logins: B2B portal user and 3 retail shoppers (1 with a store account)");
  }

  // ------------------------------------------------------------------ documents
  private async documents() {
    // LUXORA's UAE Media Council licence: needed by the ad compliance check. Details are
    // placeholders until the real licence is uploaded.
    if (!(await this.prisma.document.findFirst({ where: { type: "MEDIA_COUNCIL_LICENCE", isCompanyDoc: true } }))) {
      await this.as("manager", "POST", "/documents", {
        type: "MEDIA_COUNCIL_LICENCE",
        title: "UAE Media Council advertising licence",
        number: "MC-DEMO-2026-0457",
        issuer: "UAE Media Council",
        issuedOn: dubaiDate(-60),
        expiresOn: dubaiDate(305),
        fileUrl: "pending-upload",
        isCompanyDoc: true,
      });
    }
    // Customer trade licence copies (the Sharjah salon's licence expires soon)
    const docs = [
      { key: "bloom", number: "SEDD-000102", expires: dubaiDate(40) },
      { key: "mansoori", number: "DED-000101", expires: dubaiDate(210) },
    ];
    for (const d of docs) {
      const customerId = this.customer.get(d.key)!;
      if (await this.prisma.document.findFirst({ where: { customerId, type: "TRADE_LICENCE" } })) continue;
      await this.prisma.document.create({ data: { type: "TRADE_LICENCE", title: "Customer trade licence", number: d.number, expiresOn: new Date(d.expires), fileUrl: "pending-upload", customerId, uploadedById: this.managerId } });
    }
    this.log("  documents: Media Council licence (placeholder number), customer trade licences");
  }

  // ------------------------------------------------------------------ influencers
  private async influencers() {
    const list = [
      { key: "layla", name: "Layla Scent Diaries (demo)", email: "layla@scentdiaries.example", nationality: "Emirati", mediaPermitNo: "MC-INF-DEMO-10458", mediaPermitExpiry: dubaiDate(50), categories: ["fragrance", "luxury"], ratesNote: "Reel AED 2,500; story set AED 900", profiles: [{ channel: "INSTAGRAM", handle: "@layla.scent.demo", followers: 85000, engagementRate: "3.40" }, { channel: "TIKTOK", handle: "@layla.scent.demo", followers: 42000, engagementRate: "5.10" }] },
      { key: "oudoak", name: "Oud & Oak Reviews (demo)", email: "hello@oudandoak.example", nationality: "Jordanian", mediaPermitNo: "MC-INF-DEMO-20931", mediaPermitExpiry: dubaiDate(300), categories: ["fragrance", "men"], ratesNote: "TikTok video AED 1,800", profiles: [{ channel: "TIKTOK", handle: "@oudandoak.demo", followers: 120000, engagementRate: "6.20" }] },
    ];
    for (const i of list) {
      const existing = await this.prisma.influencer.findFirst({ where: { name: i.name } });
      if (existing) {
        this.influencer.set(i.key, existing.id);
        continue;
      }
      const { key, profiles, mediaPermitExpiry, ...data } = i;
      const row = await this.prisma.influencer.create({
        data: { ...data, mediaPermitExpiry: new Date(mediaPermitExpiry), profiles: { create: profiles.map((p) => ({ ...p, channel: p.channel as "INSTAGRAM" | "TIKTOK" })) } },
      });
      this.influencer.set(key, row.id);
    }
    this.log("  influencers: 2, with Media Council permits");
  }

  // ------------------------------------------------------------------ campaign 1: LUXORA live
  private async liveCampaign() {
    const name = "Eid Al Etihad & DSF: Niche Icons";
    let c = await this.prisma.campaign.findFirst({ where: { name } });
    if (!c) {
      c = await this.as("marketing", "POST", "/marketing/campaigns", {
        name,
        objective: "SALES",
        audience: "BOTH",
        targetMarkets: ["AE"],
        seasonTag: "DSF",
        description: "UAE National Day into the Dubai Shopping Festival: hero niche scents for retailers, salons and online shoppers.",
        startDate: dubaiDate(-10),
        endDate: dubaiDate(40),
        budgetAed: "25000",
        brandIds: ["PDM", "INI", "AMO", "CRE"].map((k) => this.brand.get(k)),
        productIds: ["PDM-LAY", "INI-OFG", "AMO-INT", "CRE-AVE"].map((k) => this.product.get(k)),
        channels: [
          { channel: "INSTAGRAM", budgetAed: "12000" },
          { channel: "TIKTOK", budgetAed: "6000" },
          { channel: "GOOGLE_ADS", budgetAed: "5000" },
          { channel: "WHATSAPP", budgetAed: "2000" },
        ],
      });
    }
    const id = c!.id;
    this.campaign.set("live", id);

    // Creatives in English and Arabic (placeholder images, no brand imagery)
    const creatives = [
      { title: "Niche Icons: hero carousel", type: "CAROUSEL", headlineEn: "Celebrate the Union in rare scents", headlineAr: "احتفل بعيد الاتحاد بعطور نادرة", bodyEn: "Layton, Oud for Greatness, Interlude Man and Aventus. Original stock with supplier invoices, delivered across the UAE.", bodyAr: "لايتون، عود فور غريتنس، إنترلود مان وأفينتوس. بضاعة أصلية بفواتير الموردين، مع التوصيل في جميع أنحاء الإمارات.", ctaEn: "Shop now", ctaAr: "تسوق الآن", hashtags: ["eidaletihad", "dsf", "nicheperfume", "luxora"], url: "https://placehold.co/1080x1350/0B0B0B/C9A646/png?text=LUXORA" },
      { title: "Trade prices for salons: story", type: "STORY", headlineEn: "Trade prices for UAE salons and retailers", headlineAr: "أسعار الجملة للصالونات ومحلات التجزئة في الإمارات", bodyEn: "Open a LUXORA trade account this DSF.", bodyAr: "افتح حساب جملة مع لوكسورا في مهرجان دبي للتسوق.", ctaEn: "Apply", ctaAr: "سجّل الآن", hashtags: ["b2b", "wholesale"], url: "https://placehold.co/1080x1920/F5F0E6/0B0B0B/png?text=LUXORA+TRADE" },
    ];
    for (const cr of creatives) {
      if (await this.prisma.adCreative.findFirst({ where: { campaignId: id, title: cr.title } })) continue;
      const { url, ...data } = cr;
      await this.as("marketing", "POST", "/marketing/creatives", { ...data, campaignId: id, assets: [{ url, mimeType: "image/png", width: 1080, height: cr.type === "STORY" ? 1920 : 1350 }] });
    }

    // Influencer deal (before the compliance check, which checks the permit)
    let deal = await this.prisma.influencerDeal.findFirst({ where: { campaignId: id, influencerId: this.influencer.get("layla") } });
    if (!deal) deal = await this.as("marketing", "POST", "/marketing/influencers/deals", { influencerId: this.influencer.get("layla"), campaignId: id, feeAed: "2500", deliverables: [{ channel: "INSTAGRAM", type: "REEL", qty: 1 }, { channel: "INSTAGRAM", type: "STORY", qty: 3 }] });

    // 8C check → Manager approval → creatives approved → launch
    c = await this.prisma.campaign.findUniqueOrThrow({ where: { id } });
    if (c.status === "DRAFT" || c.status === "COMPLIANCE_CHECK") {
      const check = await this.as("marketing", "POST", `/marketing/campaigns/${id}/compliance-check`, { pricingNotMisleading: true, arabicCopyReviewed: true, notes: "Arabic copy read by Maya; prices checked against the price list." });
      if (!check.passed) throw new Error(`Demo campaign failed the compliance check: ${check.problems.join("; ")}`);
      await this.as("marketing", "POST", `/marketing/campaigns/${id}/submit`);
    }
    await this.approve("Campaign", id);
    for (const cr of await this.prisma.adCreative.findMany({ where: { campaignId: id } })) {
      if (cr.status === "DRAFT") await this.as("marketing", "POST", `/marketing/creatives/${cr.id}/submit`);
      await this.approve("AdCreative", cr.id);
    }
    c = await this.prisma.campaign.findUniqueOrThrow({ where: { id } });
    if (c.status === "APPROVED") await this.as("marketing", "POST", `/marketing/campaigns/${id}/launch`);

    // Influencer: approved, gifted 2 testers, published, paid
    deal = await this.prisma.influencerDeal.findUniqueOrThrow({ where: { id: deal!.id } });
    if (deal!.status === "PROPOSED") await this.as("marketing", "POST", `/marketing/influencers/deals/${deal!.id}/submit`);
    await this.approve("InfluencerDeal", deal!.id);
    if (!(await this.prisma.influencerGift.findFirst({ where: { dealId: deal!.id } }))) {
      await this.as("marketing", "POST", `/marketing/influencers/${this.influencer.get("layla")}/gifts`, { dealId: deal!.id, variantId: this.v("PDM-LAY-125-T"), quantity: 2 });
    }
    deal = await this.prisma.influencerDeal.findUniqueOrThrow({ where: { id: deal!.id } });
    if (deal!.status === "CONFIRMED" || deal!.status === "CONTENT_SUBMITTED") {
      await this.as("marketing", "POST", `/marketing/influencers/deals/${deal!.id}/published`, { postUrls: ["https://www.instagram.com/p/demo-layla-1/"] });
      await this.as("marketing", "PATCH", `/marketing/influencers/deals/${deal!.id}/results`, { impressions: 64000, clicks: 1900, conversions: 14, revenueAed: "11200" });
    }
    deal = await this.prisma.influencerDeal.findUniqueOrThrow({ where: { id: deal!.id } });
    if (deal!.status === "PUBLISHED") await this.as("marketing", "POST", `/marketing/influencers/deals/${deal!.id}/pay`, { bankAccountId: this.bankId, reference: "DEMO-INF-LAYLA-01" });

    // Ad spend (Dr 6000 Advertising / Cr Bank) and daily results per channel
    const spends: [string, number, string][] = [
      ["INSTAGRAM", -9, "4200"], ["TIKTOK", -9, "1800"], ["GOOGLE_ADS", -8, "1500"], ["INSTAGRAM", -3, "2600"], ["TIKTOK", -2, "1200"], ["WHATSAPP", -1, "350"],
    ];
    for (const [channel, day, amountAed] of spends) {
      const reference = `DEMO-${channel}-${-day}`;
      if (await this.prisma.adSpendEntry.findFirst({ where: { reference } })) continue;
      await this.as("marketing", "POST", `/marketing/campaigns/${id}/spend`, { channel, date: dubaiDate(day), amountAed, bankAccountId: this.bankId, reference });
    }
    if (!(await this.prisma.campaignMetric.findFirst({ where: { campaignId: id } }))) {
      const rows = [];
      for (let day = -9; day <= -1; day++) {
        const k = 10 + day; // grows over the campaign
        rows.push({ channel: "INSTAGRAM", date: dubaiDate(day), impressions: 18000 + k * 1500, reach: 12000 + k * 900, clicks: 320 + k * 30, engagements: 900 + k * 60, leads: 4 + (k % 3), conversions: 2 + (k % 2), spendAed: "755.56" });
        rows.push({ channel: "TIKTOK", date: dubaiDate(day), impressions: 25000 + k * 2200, reach: 20000 + k * 1500, clicks: 280 + k * 25, videoViews: 14000 + k * 900, leads: 2 + (k % 2), conversions: 1, spendAed: "333.33" });
        rows.push({ channel: "GOOGLE_ADS", date: dubaiDate(day), impressions: 6000 + k * 300, clicks: 210 + k * 12, leads: 3, conversions: 1 + (k % 2), spendAed: "166.67" });
      }
      await this.as("marketing", "POST", `/marketing/campaigns/${id}/metrics`, { rows, source: "MANUAL" });
    }

    // Offer, landing page, tracking link and a scheduled post
    if (!(await this.prisma.promotion.findFirst({ where: { campaignId: id } }))) {
      const promo = await this.as("marketing", "POST", "/marketing/promotions", { name: "DSF 10% on niche icons", type: "PERCENT_OFF", value: "10", minOrderAed: "500", appliesTo: "RETAIL", campaignId: id, startsAt: dubaiDate(-10), endsAt: dubaiDate(40) });
      await this.as("marketing", "POST", `/marketing/promotions/${promo.id}/coupons`, { code: "DSF10", maxUses: 500 });
    }
    if (!(await this.prisma.landingPage.findUnique({ where: { slug: "dsf-trade-prices" } }))) {
      const page = await this.as("marketing", "POST", "/marketing/landing-pages", {
        slug: "dsf-trade-prices",
        title: "DSF trade prices for UAE retailers and salons",
        campaignId: id,
        blocks: [
          { type: "hero", props: { headline: "Trade prices on niche icons this DSF", subheadline: "Original stock, supplier invoices on file, delivery across the UAE." } },
          { type: "form", props: {} },
        ],
        formFields: [
          { key: "businessName", labelEn: "Business name", labelAr: "اسم النشاط التجاري", required: true },
          { key: "tradeLicence", labelEn: "Trade licence no.", labelAr: "رقم الرخصة التجارية" },
          { key: "email", labelEn: "Email", labelAr: "البريد الإلكتروني", type: "email", required: true },
          { key: "phone", labelEn: "Mobile", labelAr: "الجوال", type: "phone" },
        ],
      });
      await this.as("marketing", "POST", `/marketing/landing-pages/${page.id}/publish`);
    }
    if (!(await this.prisma.utmLink.findFirst({ where: { campaignId: id } }))) {
      await this.as("marketing", "POST", `/marketing/campaigns/${id}/utm-links`, { destination: "https://luxora.ae/lp/dsf-trade-prices", source: "instagram", medium: "paid_social", content: "hero-carousel" });
    }
    let account = await this.prisma.socialAccount.findFirst({ where: { name: "@luxora.perfumes", adClientId: null } });
    if (!account) account = await this.as("marketing", "POST", "/marketing/social-accounts", { channel: "INSTAGRAM", name: "@luxora.perfumes", externalId: "demo-instagram-account" });
    if (!(await this.prisma.socialPost.findFirst({ where: { campaignId: id } }))) {
      const creative = await this.prisma.adCreative.findFirstOrThrow({ where: { campaignId: id, type: "CAROUSEL" } });
      const at = new Date(Date.now() + 2 * DAY);
      at.setUTCHours(15, 0, 0, 0); // 7 pm in Dubai
      await this.as("marketing", "POST", "/marketing/social-posts", { socialAccountId: account!.id, campaignId: id, creativeId: creative.id, caption: "Rare scents for Eid Al Etihad and DSF. Code DSF10 for 10% off. #luxora #dsf", scheduledAt: at.toISOString() });
    }
    this.log("  campaign 1: LUXORA's live National Day / DSF campaign with creatives, spend, results and an influencer");
  }

  // ------------------------------------------------------------------ campaign 2: draft
  private async draftCampaign() {
    const name = "Valentine's 2027: Gifts for Two";
    let c = await this.prisma.campaign.findFirst({ where: { name } });
    if (!c) {
      c = await this.as("marketing", "POST", "/marketing/campaigns", {
        name,
        objective: "SALES",
        audience: "RETAIL",
        seasonTag: "VALENTINES",
        description: "Gift sets and pairs from Kilian Paris and Byredo for Valentine's Day.",
        startDate: dubaiDate(54),
        endDate: dubaiDate(67),
        budgetAed: "12000",
        brandIds: [this.brand.get("KIL"), this.brand.get("BYR")],
        productIds: [this.product.get("KIL-LDB"), this.product.get("KIL-ANG"), this.product.get("BYR-GYP")],
        channels: [{ channel: "INSTAGRAM", budgetAed: "7000" }, { channel: "SNAPCHAT", budgetAed: "3000" }, { channel: "EMAIL", budgetAed: "2000" }],
      });
    }
    this.campaign.set("draft", c!.id);
    if (!(await this.prisma.adCreative.findFirst({ where: { campaignId: c!.id } }))) {
      // English only for now: the compliance check will ask for the Arabic copy.
      await this.as("marketing", "POST", "/marketing/creatives", { campaignId: c!.id, title: "Gifts for two: first draft", type: "IMAGE", headlineEn: "Two scents, one story", bodyEn: "Love, Don't Be Shy and Gypsy Water, gift wrapped.", hashtags: ["valentines", "luxora"], assets: [{ url: "https://placehold.co/1080x1080/F5F0E6/0B0B0B/png?text=DRAFT", mimeType: "image/png", width: 1080, height: 1080 }] });
    }
    this.log("  campaign 2: Valentine's draft");
  }

  // ------------------------------------------------------------------ sales
  static readonly ORDERS: {
    key: string;
    customer: string;
    lines: [string, number][];
    deliver: boolean;
    payment?: { method: "BANK_TRANSFER" | "CASH" | "CARD"; share: number; reference: string };
    pdc?: { chequeNo: string; bankName: string; inDays: number };
    campaign?: boolean;
  }[] = [
    { key: "SO-01", customer: "mansoori", lines: [["PDM-LAY-125", 12], ["CRE-AVE-100", 6], ["TF-OUW-100", 6]], deliver: true, payment: { method: "BANK_TRANSFER", share: 1, reference: "DEMO-FT-0001" } },
    { key: "SO-02", customer: "bloom", lines: [["PDM-DEL-75", 6], ["DIO-MID-100", 6], ["HER-TWI-85", 2]], deliver: true, payment: { method: "BANK_TRANSFER", share: 0.5, reference: "DEMO-FT-0002" } },
    { key: "SO-03", customer: "khaleej", lines: [["INI-OFG-90", 10], ["AMO-INT-100", 6], ["MIZ-PFO-100", 4]], deliver: true, pdc: { chequeNo: "004512", bankName: "Abu Dhabi Commercial Bank", inDays: 2 }, campaign: true },
    { key: "SO-04", customer: "scenthub", lines: [["DIO-SAU-100", 24], ["CHA-BDC-100", 12]], deliver: true },
    { key: "SO-05", customer: "glow", lines: [["BYR-GYP-100", 6], ["BYR-BAL-100", 6], ["KIL-ANG-50", 6]], deliver: true, payment: { method: "BANK_TRANSFER", share: 1, reference: "DEMO-FT-0005" }, campaign: true },
    { key: "SO-06", customer: "salmiya", lines: [["NIS-HAC-100", 6], ["NIS-ANI-100", 6], ["PDM-LAY-125", 6]], deliver: true, payment: { method: "BANK_TRANSFER", share: 1, reference: "DEMO-SWIFT-0006" } },
    { key: "SO-07", customer: "corporate", lines: [["TF-TOV-100", 10]], deliver: false },
    { key: "SO-08", customer: "pearl", lines: [["CHA-COM-100", 3], ["PEN-HAL-100", 2]], deliver: true, payment: { method: "CASH", share: 1, reference: "DEMO-CASH-0008" } },
  ];

  private async sales() {
    for (const o of Seeder.ORDERS) {
      const notes = `Demo order ${marker(o.key)}`;
      let order: Any = await this.prisma.salesOrder.findFirst({ where: { notes } });
      if (!order) {
        order = await this.as("manager", "POST", "/sales/orders", {
          customerId: this.customer.get(o.customer),
          warehouseId: this.warehouseId,
          notes,
          campaignId: o.campaign ? this.campaign.get("live") : undefined,
          lines: o.lines.map(([sku, quantity]) => ({ variantId: this.v(sku), quantity })),
        });
      }
      if (order.status === "DRAFT") {
        await this.as("manager", "POST", `/sales/orders/${order.id}/confirm`, { overrideCredit: true });
        order = await this.prisma.salesOrder.findUniqueOrThrow({ where: { id: order.id } });
      }
      if (!o.deliver) continue;
      if (["CONFIRMED", "PICKING", "PACKED", "PARTIALLY_DELIVERED"].includes(order.status)) {
        await this.as("warehouse", "POST", `/sales/orders/${order.id}/deliveries`, { receivedBy: "Store manager", notes: "Delivered by LUXORA van" });
      }
      let invoice: Any = await this.prisma.invoice.findFirst({ where: { salesOrderId: order.id } });
      if (!invoice) invoice = await this.as("manager", "POST", `/sales/orders/${order.id}/invoice`);

      const customerId = this.customer.get(o.customer)!;
      if (o.payment && !(await this.prisma.payment.findFirst({ where: { reference: o.payment.reference } }))) {
        const amount = (Math.round(Number(invoice.total) * o.payment.share * 100) / 100).toFixed(2);
        await this.as("accounts", "POST", "/finance/payments", {
          direction: "RECEIVED",
          method: o.payment.method,
          amount,
          customerId,
          bankAccountId: o.payment.method === "CASH" ? undefined : this.bankId,
          reference: o.payment.reference,
          allocations: [{ invoiceId: invoice.id, amount }],
        });
      }
      if (o.pdc && !(await this.prisma.postDatedCheque.findFirst({ where: { chequeNo: o.pdc.chequeNo, customerId } }))) {
        // Dated in two days: the worker reminds Accounts to deposit it.
        await this.as("accounts", "POST", "/finance/pdcs", { customerId, chequeNo: o.pdc.chequeNo, bankName: o.pdc.bankName, chequeDate: dubaiDate(o.pdc.inDays), amount: invoice.total.toString(), notes: `For invoice ${invoice.number}` });
      }
    }
    this.log(`  sales: ${Seeder.ORDERS.length} orders (7 delivered and invoiced, 1 export, 1 waiting for delivery), payments and a post-dated cheque`);
  }

  // ------------------------------------------------------------------ agency (8B)
  private async agency() {
    const clients = [
      { key: "velvet", companyName: "Velvet Rose Beauty Salon LLC", industry: "salon", emirate: "Dubai", address: "Jumeirah Beach Road, Jumeirah 2, Dubai", contactName: "Rania Saleh", email: "owner@velvetrose.example", phone: "+971 50 000 3001", trn: "100400000000201", tradeLicenceNo: "DED-000201" },
      { key: "shopnest", companyName: "Shopnest Beauty Online FZ-LLC", industry: "online retailer", emirate: "Dubai", address: "Dubai Silicon Oasis, Dubai", contactName: "Daniel Okafor", email: "marketing@shopnest.example", phone: "+971 50 000 3002", trn: "100400000000202" },
    ];
    for (const c of clients) {
      const existing = await this.prisma.adClient.findFirst({ where: { companyName: c.companyName } });
      if (existing) {
        this.adClient.set(c.key, existing.id);
        continue;
      }
      const { key, ...body } = c;
      const created = await this.as("manager", "POST", "/agency/clients", { ...body, accountManagerId: this.staffId.get("marketing"), notes: `Demo ad client ${marker(key)}` });
      this.adClient.set(key, created.id);
    }
    const clientRole = await this.prisma.role.findUniqueOrThrow({ where: { key: "AD_CLIENT" } });
    for (const l of DEMO_CLIENT_LOGINS) {
      const client = await this.prisma.adClient.findFirstOrThrow({ where: { companyName: l.client } });
      await this.prisma.user.upsert({
        where: { email: l.email },
        update: {},
        create: { type: "AD_CLIENT", email: l.email, fullName: l.fullName, roleId: clientRole.id, adClientId: client.id, passwordHash: await argon2.hash(DEMO_PASSWORDS.clientPortal) },
      });
    }
    const velvetLogin: Credentials = { email: DEMO_CLIENT_LOGINS[0].email, password: DEMO_PASSWORDS.clientPortal };
    const packages = await this.prisma.servicePackage.findMany();
    const pkg = (key: string) => packages.find((p) => p.key === key)!.id;

    // --- Velvet Rose: proposal → accepted in the portal → contract signed by both → ACTIVE
    const velvetId = this.adClient.get("velvet")!;
    let proposal: Any = await this.prisma.agencyProposal.findFirst({ where: { adClientId: velvetId } });
    if (!proposal) {
      proposal = await this.as("manager", "POST", "/agency/proposals", {
        adClientId: velvetId,
        brief: "Fill weekday appointments and grow bridal-season bookings on Instagram during DSF; launch a small retail perfume corner.",
        objectives: "120 bridal enquiries a month; cost per lead under AED 60.",
        validUntil: dubaiDate(30),
        mediaBudgetAed: "15000",
        items: [{ packageId: pkg("SMM_PRO") }, { packageId: pkg("PAID_ADS_MGMT") }],
      });
    }
    if (proposal.status === "DRAFT") await this.as("manager", "POST", `/agency/proposals/${proposal.id}/submit`);
    await this.approve("AgencyProposal", proposal.id);
    proposal = await this.prisma.agencyProposal.findUniqueOrThrow({ where: { id: proposal.id } });
    if (proposal.status === "SENT") await this.as(velvetLogin, "POST", `/portal/client/proposals/${proposal.id}/accept`);
    let contract: Any = await this.prisma.adContract.findFirstOrThrow({ where: { proposalId: proposal.id } });
    if (contract.status === "DRAFT") {
      if (!contract.signedByClientAt) await this.as(velvetLogin, "POST", `/portal/client/contracts/${contract.id}/sign`);
      await this.as("manager", "POST", `/agency/contracts/${contract.id}/sign`);
    }
    contract = await this.prisma.adContract.findUniqueOrThrow({ where: { id: contract.id } });

    // Client campaign
    const name = "Velvet Rose: DSF bridal season";
    let c: Any = await this.prisma.campaign.findFirst({ where: { name } });
    if (!c) {
      c = await this.as("marketing", "POST", "/marketing/campaigns", {
        name,
        ownerType: "AGENCY_CLIENT",
        adClientId: velvetId,
        adContractId: contract.id,
        objective: "LEADS",
        audience: "RETAIL",
        description: "Instagram and TikTok lead ads for bridal packages, with a booking form.",
        startDate: dubaiDate(-7),
        endDate: dubaiDate(38),
        budgetAed: "15000",
        channels: [{ channel: "INSTAGRAM", budgetAed: "11000" }, { channel: "TIKTOK", budgetAed: "4000" }],
      });
    }
    const cid = c.id;
    this.campaign.set("agency", cid);
    if (!(await this.prisma.adCreative.findFirst({ where: { campaignId: cid } }))) {
      await this.as("marketing", "POST", "/marketing/creatives", { campaignId: cid, title: "Bridal glow: DSF banner", type: "BANNER", headlineEn: "Your bridal glow starts here", headlineAr: "إطلالتك كعروس تبدأ هنا", bodyEn: "Book a bridal trial this DSF and get a complimentary scent consultation.", bodyAr: "احجزي تجربة العروس في مهرجان دبي للتسوق واحصلي على استشارة عطور مجانية.", ctaEn: "Book now", ctaAr: "احجزي الآن", assets: [{ url: "https://placehold.co/1920x640/F5F0E6/0B0B0B/png?text=VELVET+ROSE", mimeType: "image/png", width: 1920, height: 640 }] });
    }
    c = await this.prisma.campaign.findUniqueOrThrow({ where: { id: cid } });
    if (c.status === "DRAFT" || c.status === "COMPLIANCE_CHECK") {
      const check = await this.as("marketing", "POST", `/marketing/campaigns/${cid}/compliance-check`, { pricingNotMisleading: true, arabicCopyReviewed: true });
      if (!check.passed) throw new Error(`Demo agency campaign failed the compliance check: ${check.problems.join("; ")}`);
      await this.as("marketing", "POST", `/marketing/campaigns/${cid}/submit`);
    }
    await this.approve("Campaign", cid);
    c = await this.prisma.campaign.findUniqueOrThrow({ where: { id: cid } });
    if (c.status === "APPROVED") await this.as("marketing", "POST", `/marketing/campaigns/${cid}/launch`);

    // The Manager approves the design, then the client approves it in the portal
    const creative = await this.prisma.adCreative.findFirstOrThrow({ where: { campaignId: cid } });
    if (creative.status === "DRAFT") await this.as("marketing", "POST", `/marketing/creatives/${creative.id}/submit`);
    await this.approve("AdCreative", creative.id);
    if ((await this.prisma.adCreative.findUniqueOrThrow({ where: { id: creative.id } })).status === "IN_REVIEW") {
      await this.as(velvetLogin, "POST", `/portal/client/creatives/${creative.id}/decision`, { decision: "APPROVED", comment: "Lovely, please go ahead." });
    }

    // Media budget: the client's own ad money, kept apart from LUXORA's fee
    let budget: Any = await this.prisma.mediaBudget.findFirst({ where: { adClientId: velvetId } });
    if (!budget) budget = await this.as("marketing", "POST", "/agency/media-budgets", { adClientId: velvetId, contractId: contract.id, name: "DSF Meta & TikTok budget", plannedAed: "15000", lowBalanceAlertAed: "1500" });
    await this.approve("MediaBudget", budget.id);
    if (!(await this.prisma.payment.findFirst({ where: { reference: "DEMO-VELVET-TOPUP-01" } }))) {
      await this.as("manager", "POST", `/agency/media-budgets/${budget.id}/top-ups`, { amountAed: "15000", bankAccountId: this.bankId, reference: "DEMO-VELVET-TOPUP-01", date: dubaiDate(-7) });
    }
    for (const [channel, day, amountAed] of [["INSTAGRAM", -6, "2600"], ["TIKTOK", -5, "900"], ["INSTAGRAM", -2, "1900"]] as const) {
      const reference = `DEMO-VELVET-${channel}${day}`;
      if (await this.prisma.adSpendEntry.findFirst({ where: { reference } })) continue;
      await this.as("marketing", "POST", `/marketing/campaigns/${cid}/spend`, { channel, date: dubaiDate(day), amountAed, mediaBudgetId: budget.id, bankAccountId: this.bankId, reference });
    }
    if (!(await this.prisma.campaignMetric.findFirst({ where: { campaignId: cid } }))) {
      await this.as("marketing", "POST", `/marketing/campaigns/${cid}/metrics`, {
        rows: [
          { channel: "INSTAGRAM", date: dubaiDate(-6), impressions: 52000, reach: 31000, clicks: 1150, leads: 38, spendAed: "2600" },
          { channel: "TIKTOK", date: dubaiDate(-5), impressions: 47000, reach: 36000, clicks: 640, videoViews: 29000, leads: 14, spendAed: "900" },
          { channel: "INSTAGRAM", date: dubaiDate(-2), impressions: 39000, reach: 25000, clicks: 910, leads: 31, spendAed: "1900" },
        ],
      });
    }

    // LUXORA's own ad space sold to the client: storefront hero banner for 2 weeks
    if (!(await this.prisma.adSlotBooking.findFirst({ where: { adClientId: velvetId } }))) {
      const slot = await this.prisma.adSlot.findFirstOrThrow({ where: { placement: "home.hero" } });
      const start = new Date(`${dubaiDate(1)}T00:00:00+04:00`);
      const booking = await this.as("marketing", "POST", "/agency/bookings", { slotId: slot.id, adClientId: velvetId, campaignId: cid, creativeId: creative.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 14 * DAY).toISOString(), targetUrl: "https://luxora.ae/lp/dsf-trade-prices" });
      await this.as("marketing", "POST", `/agency/bookings/${booking.id}/confirm`);
    }

    // Monthly agency invoice (retainer + % of spend + banner space), left unpaid
    const period = dubaiPeriod();
    if (!(await this.prisma.invoice.findFirst({ where: { adContractId: contract.id, servicePeriod: period } }))) {
      await this.as("manager", "POST", `/agency/contracts/${contract.id}/invoice`, { period });
    }
    if (!(await this.prisma.timeEntry.findFirst({ where: { adClientId: velvetId } }))) {
      await this.as("marketing", "POST", "/agency/time", { adClientId: velvetId, minutes: 480, hourlyCostAed: "95", date: dubaiDate(-6), note: "Shoot planning and bridal content edit" });
      await this.as("marketing", "POST", "/agency/time", { adClientId: velvetId, minutes: 300, hourlyCostAed: "95", date: dubaiDate(-2), note: "Ad set optimisation and weekly report" });
    }
    if (!(await this.prisma.clientReport.findFirst({ where: { adClientId: velvetId, period } }))) {
      const report = await this.as("marketing", "POST", "/agency/reports", { adClientId: velvetId, period, recommendations: "Instagram leads cost less than TikTok; move AED 1,000 of the TikTok budget to Instagram Reels for the last two DSF weeks." });
      await this.as("marketing", "POST", `/agency/reports/${report.id}/send`);
    }

    // --- Shopnest: proposal sent, waiting for the client to accept in the portal
    const shopnestId = this.adClient.get("shopnest")!;
    let p2: Any = await this.prisma.agencyProposal.findFirst({ where: { adClientId: shopnestId } });
    if (!p2) {
      p2 = await this.as("manager", "POST", "/agency/proposals", {
        adClientId: shopnestId,
        brief: "Monthly social media management and product photography for a new perfume and skincare range.",
        validUntil: dubaiDate(21),
        items: [{ packageId: pkg("SMM_BASIC") }, { packageId: pkg("CONTENT_CREATION"), quantity: "8" }],
      });
    }
    if (p2.status === "DRAFT") await this.as("manager", "POST", `/agency/proposals/${p2.id}/submit`);
    await this.approve("AgencyProposal", p2.id);
    this.log("  agency: 2 ad clients with portal logins; Velvet Rose has a signed contract, media budget, live campaign, banner booking, invoice and report");
  }

  // ------------------------------------------------------------------ expenses
  private async expenses() {
    const list = [
      { date: dubaiDate(-20), accountCode: "6200", vendor: "Shams Business Center", description: "Flexi desk service fee (demo)", amount: "2500", vatAmount: "125", paidVia: "BANK_TRANSFER" },
      { date: dubaiDate(-12), accountCode: "6400", vendor: "Local courier (demo)", description: "Courier charges: Abu Dhabi and Sharjah deliveries", amount: "640", vatAmount: "32", paidVia: "CARD" },
      { date: dubaiDate(-4), accountCode: "6500", vendor: "IT services (demo)", description: "Barcode scanner and label printer", amount: "1180", vatAmount: "59", paidVia: "BANK_TRANSFER" },
    ];
    for (const e of list) {
      if (await this.prisma.expense.findFirst({ where: { description: e.description } })) continue;
      await this.as("accounts", "POST", "/finance/expenses", { ...e, bankAccountId: e.paidVia === "CASH" ? undefined : this.bankId });
    }
    this.log("  finance: 3 expenses");
  }

  // ------------------------------------------------------------------ CRM pipeline
  private async crm() {
    const sources = await this.prisma.leadSource.findMany();
    const src = (name: string) => sources.find((s) => s.name === name)?.id;
    const leads = [
      { companyName: "Marina Glow Spa", contactName: "Lina Yousef", email: "lina@marinaglow.example", customerType: "SALON", interestedBrands: ["Parfums de Marly", "Kilian Paris"], estValueAed: "18000", leadSourceId: src("Instagram"), stage: "NEW" },
      { companyName: "Fujairah Fragrance Corner", contactName: "Omar Saleh", email: "omar@fujfragrance.example", customerType: "RETAILER", interestedBrands: ["Amouage", "Initio"], estValueAed: "35000", leadSourceId: src("Referral"), stage: "CONTACTED" },
      { companyName: "Doha Scents Trading", contactName: "Yousef Al Kuwari", email: "yousef@dohascents.example", customerType: "EXPORT_BUYER", countryCode: "QA", interestedBrands: ["Creed", "Nishane"], estValueAed: "60000", leadSourceId: src("Exhibition"), stage: "SAMPLE_SENT" },
      { companyName: "Oud Lane Online", contactName: "Sana Mirza", email: "sana@oudlane.example", customerType: "ONLINE_SELLER", interestedBrands: ["Tom Ford", "Memo Paris"], estValueAed: "22000", leadSourceId: src("Landing page"), stage: "NEGOTIATION", campaign: true },
    ];
    for (const l of leads) {
      if (await this.prisma.lead.findFirst({ where: { companyName: l.companyName } })) continue;
      const { stage, campaign, ...body } = l;
      const lead = await this.as("sales", "POST", "/crm/leads", { ...body, ownerId: this.staffId.get("sales"), campaignId: campaign ? this.campaign.get("live") : undefined });
      if (stage !== "NEW") await this.as("sales", "PATCH", `/crm/leads/${lead.id}`, { stage });
    }
    const tasks = [
      { type: "TASK", subject: "Collect the cheque from Oud Al Khaleej", dueAt: new Date(Date.now() + DAY).toISOString(), customerId: this.customer.get("khaleej") },
      { type: "CALL", subject: "Follow up Bloom Beauty Salon on the Valentine's order", dueAt: new Date(Date.now() + 3 * DAY).toISOString(), customerId: this.customer.get("bloom") },
      { type: "VISIT", subject: "Visit Scent Hub in Ras Al Khaimah with testers", doneAt: new Date(Date.now() - 5 * DAY).toISOString(), customerId: this.customer.get("scenthub"), body: "Showed the Nishane range; they want a price list for 50+ units." },
    ];
    for (const t of tasks) {
      if (await this.prisma.activity.findFirst({ where: { subject: t.subject } })) continue;
      await this.as("sales", "POST", "/crm/activities", t);
    }
    this.log("  crm: 4 leads across the pipeline, 3 activities");
  }

  // ------------------------------------------------------------------ approvals for the Manager's inbox
  private async waitingForTheManager() {
    // 1. Sales offers 15% off to a salon: below the minimum price → DISCOUNT_BELOW_MIN
    const notes = `Valentine's opening order offer ${marker("QT-BLOOM")}`;
    if (!(await this.prisma.quotation.findFirst({ where: { notes } }))) {
      const qt = await this.as("sales", "POST", "/sales/quotations", {
        customerId: this.customer.get("bloom"),
        validUntil: dubaiDate(14),
        notes,
        lines: [
          { variantId: this.v("KIL-LDB-50"), quantity: 6, discountPct: 15 },
          { variantId: this.v("PDM-DEL-75"), quantity: 6, discountPct: 15 },
        ],
      });
      await this.as("sales", "POST", `/sales/quotations/${qt.id}/send`);
    }
    // 2. Sales asks for a higher credit limit → CREDIT_LIMIT_CHANGE
    const glow = this.customer.get("glow")!;
    if (!(await this.prisma.approvalRequest.findFirst({ where: { entityType: "CustomerCredit", entityId: glow, requestedById: this.staffId.get("sales") } }))) {
      await this.as("sales", "POST", `/crm/customers/${glow}/credit`, { creditLimitAed: "40000", paymentTermsDays: 45 });
    }
    // 3. Marketing books an influencer for the Valentine's campaign → INFLUENCER_DEAL
    const draft = this.campaign.get("draft")!;
    let deal: Any = await this.prisma.influencerDeal.findFirst({ where: { campaignId: draft } });
    if (!deal) deal = await this.as("marketing", "POST", "/marketing/influencers/deals", { influencerId: this.influencer.get("oudoak"), campaignId: draft, feeAed: "1800", deliverables: [{ channel: "TIKTOK", type: "VIDEO", qty: 2 }] });
    if (deal.status === "PROPOSED") await this.as("marketing", "POST", `/marketing/influencers/deals/${deal.id}/submit`);
    this.log("  approvals: 3 requests waiting for the Manager (discount, credit limit, influencer deal)");
  }
}

/** Create the demo data. Safe to run more than once. */
export async function seedDemo(prisma: PrismaClient, opts: SeedDemoOptions): Promise<SeedDemoResult> {
  try {
    return await new Seeder(prisma, opts).run();
  } catch (e) {
    if (e instanceof ApiError) throw new Error(`Demo seed stopped: ${e.message}`);
    throw e;
  }
}

// CLI: `pnpm db:seed:demo` (add --force to run with NODE_ENV=production)
if (require.main === module) {
  const force = process.argv.includes("--force");
  if (process.env.NODE_ENV === "production" && !force) {
    console.error("Refusing to load demo data with NODE_ENV=production. Demo data is for trying the system out; add --force if you really mean it.");
    process.exit(1);
  }
  const managerEmail = process.env.MANAGER_EMAIL ?? "althaf@luxora.ae";
  const managerPassword = process.env.MANAGER_PASSWORD;
  if (!managerPassword) {
    console.error("Set MANAGER_PASSWORD (the Manager's login from the core seed) before loading demo data.");
    process.exit(1);
  }
  const apiUrl = (process.env.DEMO_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
  const prisma = new PrismaClient();
  console.log(`Loading LUXORA demo data through ${apiUrl} ...`);
  seedDemo(prisma, { apiUrl, managerEmail, managerPassword })
    .then((r) => {
      console.log(`Demo data ready (${r.apiCalls} API calls): ${JSON.stringify(r.counts)}`);
      console.log("Demo logins are listed in docs/07-demo-data.md.");
    })
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
