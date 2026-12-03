/**
 * Core reference data that every LUXORA Hub install needs:
 * roles + permissions, approval rules, currencies, countries, warehouses,
 * company profile, and the Manager (Super Admin) account.
 *
 * Safe to run more than once (everything is an upsert).
 * The full demo data (brands, products, customers, campaigns) is Step 7.
 */
import * as argon2 from "argon2";
import { PrismaClient } from "@prisma/client";
import {
  APPROVAL_TYPES,
  DEFAULT_APPROVAL_THRESHOLDS,
  PERMISSIONS,
  ROLE_KEYS,
  ROLE_PERMISSIONS,
} from "@luxora/shared";

const ROLE_NAMES: Record<(typeof ROLE_KEYS)[number], string> = {
  SUPER_ADMIN: "Super Admin / Manager",
  SALES: "Sales Executive",
  WAREHOUSE: "Warehouse / Logistics",
  ACCOUNTANT: "Accountant",
  MARKETING: "Marketing Manager",
  AD_CLIENT: "Ad Client (external)",
  B2B_CUSTOMER: "B2B Customer (external)",
  RETAIL_CUSTOMER: "Retail Customer (external)",
};

export const COMPANY_PROFILE = {
  legalName: "LUXORA Perfume & Cosmetics Trading LLC",
  legalNameAr: "لوكسورا لتجارة العطور ومستحضرات التجميل ش.ذ.م.م",
  companyType: "Limited Liability Company",
  registrationAuthority: "Sharjah Media City Free Zone Authority (SHAMS)",
  formationNumber: "2541889",
  licenceNumber: "2541889.01",
  licenceIssuedOn: "2025-10-28",
  licenceExpiresOn: "2026-10-27",
  manager: { name: "Althaf Najeeb", title: "Manager" },
  registeredAddress: "Shams Business Center, Sharjah Media City Free Zone, Al Messaned, Sharjah, UAE",
  facilityType: "Flexi Desk",
  businessAddress: "44-12 Al Daghaya Street, Al Daghaya, Deira, Dubai, UAE",
  phone: "+971 55 389 4353",
  trn: null as string | null, // add when VAT registration certificate is available
  isFreeZone: true,
  licensedActivities: [
    "Wholesale of perfumery, cosmetics, beauty products and soaps",
    "Non-specialized wholesale trade",
    "General trading",
    "Retail sale of watches, clocks and jewellery",
    "Retail sale of products over the internet",
    "Online advertising",
    "Advertising agency",
  ],
};

const CURRENCIES = [
  { code: "AED", name: "UAE Dirham", symbol: "د.إ", isBase: true },
  { code: "USD", name: "US Dollar", symbol: "$", isBase: false },
  { code: "EUR", name: "Euro", symbol: "€", isBase: false },
  { code: "GBP", name: "Pound Sterling", symbol: "£", isBase: false },
  { code: "SAR", name: "Saudi Riyal", symbol: "ر.س", isBase: false },
];

const COUNTRIES = [
  { code: "AE", nameEn: "United Arab Emirates", nameAr: "الإمارات العربية المتحدة", isGcc: true },
  { code: "SA", nameEn: "Saudi Arabia", nameAr: "المملكة العربية السعودية", isGcc: true },
  { code: "KW", nameEn: "Kuwait", nameAr: "الكويت", isGcc: true },
  { code: "QA", nameEn: "Qatar", nameAr: "قطر", isGcc: true },
  { code: "BH", nameEn: "Bahrain", nameAr: "البحرين", isGcc: true },
  { code: "OM", nameEn: "Oman", nameAr: "عُمان", isGcc: true },
  { code: "FR", nameEn: "France", nameAr: "فرنسا", isGcc: false },
  { code: "GB", nameEn: "United Kingdom", nameAr: "المملكة المتحدة", isGcc: false },
  { code: "IT", nameEn: "Italy", nameAr: "إيطاليا", isGcc: false },
  { code: "US", nameEn: "United States", nameAr: "الولايات المتحدة", isGcc: false },
  { code: "TR", nameEn: "Türkiye", nameAr: "تركيا", isGcc: false },
  { code: "CH", nameEn: "Switzerland", nameAr: "سويسرا", isGcc: false },
  { code: "SE", nameEn: "Sweden", nameAr: "السويد", isGcc: false },
  { code: "IN", nameEn: "India", nameAr: "الهند", isGcc: false },
];

/**
 * Chart of accounts. "system" accounts are used by automatic postings and cannot be
 * deleted. Codes are referenced in apps/api/src/finance/ledger/accounts.ts.
 */
export const CHART_OF_ACCOUNTS: { code: string; name: string; type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE" }[] = [
  // Assets
  { code: "1000", name: "Cash on hand", type: "ASSET" },
  { code: "1010", name: "Bank: main AED account", type: "ASSET" },
  { code: "1050", name: "Cheques in hand (PDC receivable)", type: "ASSET" },
  { code: "1100", name: "Accounts receivable", type: "ASSET" },
  { code: "1200", name: "Inventory", type: "ASSET" },
  { code: "1300", name: "VAT input (recoverable)", type: "ASSET" },
  { code: "1400", name: "Prepayments & deposits", type: "ASSET" },
  // Liabilities
  { code: "2000", name: "Accounts payable", type: "LIABILITY" },
  { code: "2050", name: "Goods received not invoiced", type: "LIABILITY" },
  { code: "2100", name: "VAT output payable", type: "LIABILITY" },
  { code: "2150", name: "Client media funds held", type: "LIABILITY" },
  { code: "2200", name: "Customer advances", type: "LIABILITY" },
  { code: "2300", name: "Salaries & commissions payable", type: "LIABILITY" },
  // Equity
  { code: "3000", name: "Share capital", type: "EQUITY" },
  { code: "3100", name: "Retained earnings", type: "EQUITY" },
  { code: "3900", name: "Opening balance equity", type: "EQUITY" },
  // Income
  { code: "4000", name: "Sales: wholesale & B2B", type: "INCOME" },
  { code: "4010", name: "Sales: online store", type: "INCOME" },
  { code: "4020", name: "Sales: export", type: "INCOME" },
  { code: "4100", name: "Advertising agency services", type: "INCOME" },
  { code: "4200", name: "Ad space income", type: "INCOME" },
  { code: "4900", name: "Sales returns & credit notes", type: "INCOME" },
  // Cost of sales & expenses
  { code: "5000", name: "Cost of goods sold", type: "EXPENSE" },
  { code: "5100", name: "Stock write-offs & damage", type: "EXPENSE" },
  { code: "5110", name: "Samples & testers", type: "EXPENSE" },
  { code: "5120", name: "Influencer gifted products", type: "EXPENSE" },
  { code: "5200", name: "Media spend recharged to clients", type: "EXPENSE" },
  { code: "6000", name: "Advertising & marketing", type: "EXPENSE" },
  { code: "6100", name: "Salaries & commissions", type: "EXPENSE" },
  { code: "6200", name: "Rent, licence & government fees", type: "EXPENSE" },
  { code: "6300", name: "Bank charges", type: "EXPENSE" },
  { code: "6400", name: "Courier & delivery", type: "EXPENSE" },
  { code: "6500", name: "Office & IT", type: "EXPENSE" },
  { code: "6900", name: "Other expenses", type: "EXPENSE" },
  { code: "7000", name: "Exchange gains & losses", type: "EXPENSE" },
];

export interface SeedCoreOptions {
  managerEmail: string;
  managerPassword: string;
}

export async function seedCore(prisma: PrismaClient, opts: SeedCoreOptions) {
  // Permissions
  const allKeys = new Set<string>(["*", ...Object.values(PERMISSIONS)]);
  for (const key of allKeys) {
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, module: key === "*" ? "all" : key.split(":")[0] },
    });
  }

  // Roles + their permissions
  for (const roleKey of ROLE_KEYS) {
    const role = await prisma.role.upsert({
      where: { key: roleKey },
      update: { name: ROLE_NAMES[roleKey] },
      create: { key: roleKey, name: ROLE_NAMES[roleKey], isSystem: true },
    });
    const perms = await prisma.permission.findMany({ where: { key: { in: ROLE_PERMISSIONS[roleKey] } } });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
    });
  }

  // Approval rules: the Manager approves everything by default
  for (const type of APPROVAL_TYPES) {
    await prisma.approvalRule.upsert({
      where: { type },
      update: {},
      create: { type, approverRoleKey: "SUPER_ADMIN", thresholdAed: DEFAULT_APPROVAL_THRESHOLDS[type] },
    });
  }

  for (const c of CURRENCIES) await prisma.currency.upsert({ where: { code: c.code }, update: {}, create: c });
  // USD is pegged at 3.6725
  await prisma.exchangeRate.upsert({
    where: { currencyCode_effectiveOn: { currencyCode: "USD", effectiveOn: new Date("2025-01-01") } },
    update: {},
    create: { currencyCode: "USD", rateToAed: "3.6725", effectiveOn: new Date("2025-01-01"), source: "peg" },
  });
  for (const c of COUNTRIES) await prisma.country.upsert({ where: { code: c.code }, update: {}, create: c });

  await prisma.warehouse.upsert({
    where: { code: "DXB-DEIRA" },
    update: {},
    create: { code: "DXB-DEIRA", name: "Deira Warehouse", type: "OWN", address: "44-12 Al Daghaya Street, Al Daghaya, Deira", emirate: "Dubai" },
  });
  await prisma.warehouse.upsert({
    where: { code: "IN-TRANSIT" },
    update: {},
    create: { code: "IN-TRANSIT", name: "In Transit", type: "IN_TRANSIT" },
  });

  for (const a of CHART_OF_ACCOUNTS) {
    await prisma.account.upsert({ where: { code: a.code }, update: {}, create: { ...a, isSystem: true } });
  }
  const bankLedger = await prisma.account.findUniqueOrThrow({ where: { code: "1010" } });
  await prisma.bankAccount.upsert({
    where: { accountId: bankLedger.id },
    update: {},
    create: { accountId: bankLedger.id, bankName: "Main bank", accountName: COMPANY_PROFILE.legalName, currencyCode: "AED" },
  });

  await prisma.setting.upsert({ where: { key: "company.profile" }, update: {}, create: { key: "company.profile", value: COMPANY_PROFILE } });
  await prisma.setting.upsert({
    where: { key: "numbering" },
    update: {},
    create: { key: "numbering", value: { prefix: "LUX", padding: 4 } },
  });

  // The Manager: Super Admin, signatory on invoices and contracts
  const superAdmin = await prisma.role.findUniqueOrThrow({ where: { key: "SUPER_ADMIN" } });
  const manager = await prisma.user.upsert({
    where: { email: opts.managerEmail },
    update: {},
    create: {
      type: "STAFF",
      email: opts.managerEmail,
      phone: "+971553894353",
      fullName: "Althaf Najeeb",
      title: "Manager",
      isSignatory: true,
      roleId: superAdmin.id,
      passwordHash: await argon2.hash(opts.managerPassword),
    },
  });

  await seedMarketing(prisma);

  // The SHAMS trade licence goes into the document vault so expiry alerts run from day one.
  const licence = await prisma.document.findFirst({ where: { type: "TRADE_LICENCE", number: COMPANY_PROFILE.licenceNumber } });
  if (!licence) {
    await prisma.document.create({
      data: {
        type: "TRADE_LICENCE",
        title: "SHAMS trade licence",
        number: COMPANY_PROFILE.licenceNumber,
        issuer: "SHAMS",
        issuedOn: new Date(COMPANY_PROFILE.licenceIssuedOn),
        expiresOn: new Date(COMPANY_PROFILE.licenceExpiresOn),
        fileUrl: "pending-upload",
        isCompanyDoc: true,
        uploadedById: manager.id,
      },
    });
  }

  return { managerId: manager.id };
}

/**
 * UAE marketing seasons. Islamic dates follow the moon and are estimates:
 * confirm them each year once the official announcement is made.
 */
export const MARKETING_SEASONS: { key: string; nameEn: string; nameAr: string; startDate: string; endDate: string; year: number }[] = [
  { key: "VALENTINES", nameEn: "Valentine's Day", nameAr: "عيد الحب", startDate: "2026-02-01", endDate: "2026-02-14", year: 2026 },
  { key: "RAMADAN", nameEn: "Ramadan", nameAr: "رمضان", startDate: "2026-02-18", endDate: "2026-03-19", year: 2026 },
  { key: "EID_AL_FITR", nameEn: "Eid Al Fitr", nameAr: "عيد الفطر", startDate: "2026-03-20", endDate: "2026-03-22", year: 2026 },
  { key: "MOTHERS_DAY", nameEn: "Mother's Day (UAE)", nameAr: "عيد الأم", startDate: "2026-03-10", endDate: "2026-03-21", year: 2026 },
  { key: "EID_AL_ADHA", nameEn: "Eid Al Adha", nameAr: "عيد الأضحى", startDate: "2026-05-26", endDate: "2026-05-29", year: 2026 },
  { key: "BACK_TO_SCHOOL", nameEn: "Back to school", nameAr: "العودة إلى المدارس", startDate: "2026-08-17", endDate: "2026-09-01", year: 2026 },
  { key: "WHITE_FRIDAY", nameEn: "White Friday", nameAr: "الجمعة البيضاء", startDate: "2026-11-20", endDate: "2026-11-30", year: 2026 },
  { key: "NATIONAL_DAY", nameEn: "UAE National Day (Eid Al Etihad)", nameAr: "عيد الاتحاد", startDate: "2026-11-25", endDate: "2026-12-03", year: 2026 },
  { key: "DSF", nameEn: "Dubai Shopping Festival", nameAr: "مهرجان دبي للتسوق", startDate: "2026-12-04", endDate: "2027-01-17", year: 2026 },
  { key: "VALENTINES", nameEn: "Valentine's Day", nameAr: "عيد الحب", startDate: "2027-02-01", endDate: "2027-02-14", year: 2027 },
  { key: "RAMADAN", nameEn: "Ramadan", nameAr: "رمضان", startDate: "2027-02-08", endDate: "2027-03-09", year: 2027 },
  { key: "EID_AL_FITR", nameEn: "Eid Al Fitr", nameAr: "عيد الفطر", startDate: "2027-03-10", endDate: "2027-03-12", year: 2027 },
  { key: "MOTHERS_DAY", nameEn: "Mother's Day (UAE)", nameAr: "عيد الأم", startDate: "2027-03-10", endDate: "2027-03-21", year: 2027 },
  { key: "EID_AL_ADHA", nameEn: "Eid Al Adha", nameAr: "عيد الأضحى", startDate: "2027-05-16", endDate: "2027-05-19", year: 2027 },
  { key: "WHITE_FRIDAY", nameEn: "White Friday", nameAr: "الجمعة البيضاء", startDate: "2027-11-19", endDate: "2027-11-29", year: 2027 },
  { key: "NATIONAL_DAY", nameEn: "UAE National Day (Eid Al Etihad)", nameAr: "عيد الاتحاد", startDate: "2027-11-25", endDate: "2027-12-03", year: 2027 },
];

/** Starting price list for agency services. Prices are placeholders for the Manager to set. */
export const SERVICE_PACKAGES = [
  { key: "SMM_BASIC", nameEn: "Social media management: Basic", nameAr: "إدارة وسائل التواصل: الأساسية", billingModel: "MONTHLY_RETAINER", priceAed: "3500", inclusions: { posts: 12, stories: 12, reports: 1 } },
  { key: "SMM_PRO", nameEn: "Social media management: Pro", nameAr: "إدارة وسائل التواصل: الاحترافية", billingModel: "MONTHLY_RETAINER", priceAed: "7500", inclusions: { posts: 20, reels: 4, stories: 30, adCampaigns: 1, reports: 1 } },
  { key: "PAID_ADS_MGMT", nameEn: "Paid ads management (Meta, Google, TikTok)", nameAr: "إدارة الإعلانات المدفوعة", billingModel: "PERCENT_OF_SPEND", priceAed: "1500", percentOfSpend: "15" },
  { key: "CONTENT_CREATION", nameEn: "Content creation (photo & video)", nameAr: "إنتاج المحتوى", billingModel: "PER_DELIVERABLE", priceAed: "450" },
  { key: "INFLUENCER_CAMPAIGN", nameEn: "Influencer campaign management", nameAr: "إدارة حملات المؤثرين", billingModel: "PER_CAMPAIGN", priceAed: "5000" },
  { key: "BANNER_PLACEMENT", nameEn: "Banner placement on LUXORA channels", nameAr: "إعلان على منصات لوكسورا", billingModel: "PER_CAMPAIGN", priceAed: "1200" },
] as const;

/** LUXORA's own media space that can be sold to agency clients. */
export const AD_SLOTS = [
  { type: "STOREFRONT_HERO_BANNER", name: "Storefront home hero banner", placement: "home.hero", widthPx: 1920, heightPx: 640, pricing: "PER_WEEK", priceAed: "2500", maxConcurrent: 3 },
  { type: "STOREFRONT_CATEGORY_BANNER", name: "Category page banner", placement: "category.top", widthPx: 1200, heightPx: 300, pricing: "PER_WEEK", priceAed: "1200", maxConcurrent: 2 },
  { type: "STOREFRONT_SIDEBAR", name: "Brand page sidebar", placement: "brand.sidebar", widthPx: 300, heightPx: 600, pricing: "PER_WEEK", priceAed: "600", maxConcurrent: 1 },
  { type: "NEWSLETTER_SPONSOR", name: "Newsletter sponsor block", placement: "newsletter.sponsor", widthPx: 600, heightPx: 200, pricing: "PER_SEND", priceAed: "900", maxConcurrent: 1 },
  { type: "WHATSAPP_BROADCAST", name: "WhatsApp broadcast mention", placement: "whatsapp.broadcast", widthPx: null, heightPx: null, pricing: "PER_SEND", priceAed: "750", maxConcurrent: 1 },
  { type: "B2B_PORTAL_BANNER", name: "B2B portal dashboard banner", placement: "b2b.dashboard", widthPx: 1200, heightPx: 250, pricing: "PER_WEEK", priceAed: "1500", maxConcurrent: 1 },
] as const;

export const LEAD_SOURCES = ["Instagram", "TikTok", "Facebook", "Google", "WhatsApp", "Landing page", "Referral", "Walk-in", "Exhibition", "Influencer", "Email"];

export async function seedMarketing(prisma: PrismaClient) {
  for (const s of MARKETING_SEASONS) {
    const data = { ...s, startDate: new Date(s.startDate), endDate: new Date(s.endDate) };
    await prisma.marketingSeason.upsert({ where: { key_year: { key: s.key, year: s.year } }, update: {}, create: data });
  }
  for (const p of SERVICE_PACKAGES) {
    await prisma.servicePackage.upsert({ where: { key: p.key }, update: {}, create: { ...p } });
  }
  for (const s of AD_SLOTS) {
    const exists = await prisma.adSlot.findFirst({ where: { placement: s.placement } });
    if (!exists) await prisma.adSlot.create({ data: { ...s } });
  }
  for (const name of LEAD_SOURCES) {
    await prisma.leadSource.upsert({ where: { name }, update: {}, create: { name } });
  }
}

// CLI: `pnpm --filter @luxora/db seed`
if (require.main === module) {
  const managerEmail = process.env.MANAGER_EMAIL ?? "althaf@luxora.ae";
  const managerPassword = process.env.MANAGER_PASSWORD;
  if (!managerPassword) {
    console.error("Set MANAGER_PASSWORD before seeding (the Manager's first login password).");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  seedCore(prisma, { managerEmail, managerPassword })
    .then(() => console.log(`Core data ready. Manager login: ${managerEmail}`))
    .finally(() => prisma.$disconnect());
}
