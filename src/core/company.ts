/**
 * Company & Oman regulatory profile — the single source of truth for every
 * letterhead, invoice, receipt and login screen. Never hard-code these values
 * anywhere else.
 */
export const COMPANY = {
  name_ar: 'درواس الحديثة ش م م',
  name_en: 'Modern Mastiff LLC',
  shortName_ar: 'درواس الحديثة',
  shortName_en: 'Modern Mastiff',
  legalType_ar: 'شركة محدودة المسؤولية',
  legalType_en: 'Limited Liability Company',
  /** Commercial Registration number (السجل التجاري). */
  cr: '1248706',
  /** Tax Identification Number (الرقم الضريبي). */
  tin: '1367238',
  hq: {
    city_ar: 'صور',
    city_en: 'Sur',
    address_ar: 'صور، محافظة جنوب الشرقية، سلطنة عُمان',
    address_en: 'Sur, South Al Sharqiyah Governorate, Sultanate of Oman',
    poBox: '60',
    postalCode: '111',
  },
  phone: '+968 71209583',
  email: 'gguul78@gmail.com',
  country_ar: 'سلطنة عُمان',
  country_en: 'Sultanate of Oman',
  currency: {
    code: 'OMR',
    symbol_ar: 'ر.ع.',
    name_ar: 'ريال عُماني',
    name_en: 'Omani Rial',
    subunit_ar: 'بيسة',
    subunit_en: 'Baisa',
    decimals: 3,
  },
  /** Fiscal year: 1 January – 31 December (31/12 close). */
  fiscalYear: { startMonth: 1, startDay: 1, endMonth: 12, endDay: 31 },
  /** Oman standard VAT rate (%). The live rate is configurable in settings. */
  defaultVatPct: 5,
  timezone: 'Asia/Muscat',
} as const;

/** The company details the owner confirms on an office server's first-run screen (server mode). */
export interface CompanyIdentity {
  name_en: string;
  name_ar: string;
  cr: string;
  tin: string;
}

const LEGAL_SUFFIX_EN = /[\s,]+(L\.?L\.?C\.?|S\.?A\.?O\.?[CG]\.?|S\.?P\.?C\.?)$/i;
const LEGAL_SUFFIX_AR = /\s+(ش\s*\.?\s*م\s*\.?\s*م\.?|ش\s*\.?\s*م\s*\.?\s*ع\s*\.?\s*[مع]\.?)$/;

/**
 * Server mode: use the company details kept on the office server (confirmed, and possibly corrected, by the owner
 * at first run) for every letterhead, invoice and screen. Called once at start-up, before the app is loaded.
 * Device mode never calls it.
 */
export function applyCompanyIdentity(details: Partial<CompanyIdentity>): void {
  const target = COMPANY as unknown as Record<string, unknown>;
  for (const field of ['name_en', 'name_ar', 'cr', 'tin'] as const) {
    const value = details[field];
    if (typeof value === 'string' && value.trim()) target[field] = value.trim();
  }
  target.shortName_en = COMPANY.name_en.replace(LEGAL_SUFFIX_EN, '').trim() || COMPANY.name_en;
  target.shortName_ar = COMPANY.name_ar.replace(LEGAL_SUFFIX_AR, '').trim() || COMPANY.name_ar;
}

export interface Branch {
  id: string;
  /** Name of the premises as printed on documents. */
  name_ar: string;
  name_en: string;
  /** Town or district, for lists that show where a branch is without its full address. */
  place_ar: string;
  place_en: string;
  address_ar: string;
  address_en: string;
  /** Municipal license number, when the branch holds one. */
  license?: string;
  /** Place-of-activity (POA) registration number. */
  poa?: string;
  /** Registered commercial activity code. */
  activityCode?: string;
  isHeadOffice?: boolean;
}

export const BRANCHES: readonly Branch[] = [
  {
    id: 'HQ-SUR',
    name_ar: 'المقر الرئيسي',
    name_en: 'Head Office',
    place_ar: 'صور',
    place_en: 'Sur',
    address_ar: 'صور، محافظة جنوب الشرقية، ص.ب: 60، الرمز البريدي: 111',
    address_en: 'Sur, South Al Sharqiyah Governorate, P.O. Box 60, P.C. 111',
    isHeadOffice: true,
  },
  {
    id: 'BR1-MAWALEH',
    name_ar: 'فرع مسقط (الفرع 1)',
    name_en: 'Muscat Branch (Branch 1)',
    place_ar: 'الموالح الجنوبية، السيب',
    place_en: 'South Al Mawaleh, Al Seeb',
    address_ar: 'الموالح الجنوبية، ولاية السيب، محافظة مسقط',
    address_en: 'South Al Mawaleh, Al Seeb, Muscat Governorate',
    license: 'L3326069',
    poa: '46442634',
    activityCode: '561007',
  },
] as const;

export const HQ_BRANCH_ID = 'HQ-SUR';
export const MUSCAT_BRANCH_ID = 'BR1-MAWALEH';

/**
 * Branches a department opens in the app (a new café branch, say) are not in `BRANCHES`. A department's data
 * layer registers a lookup for them, so every document printed for such a branch carries its own name,
 * address and licence instead of the head office's.
 */
const branchLookups = new Set<(id: string) => Branch | undefined>();

/** Register a lookup for branches kept by a department. Returns a function that removes it. */
export function registerBranchLookup(lookup: (id: string) => Branch | undefined): () => void {
  branchLookups.add(lookup);
  return () => branchLookups.delete(lookup);
}

export function getBranch(id: string): Branch | undefined {
  const known = BRANCHES.find((b) => b.id === id);
  if (known) return known;
  for (const lookup of branchLookups) {
    const found = lookup(id);
    if (found) return found;
  }
  return undefined;
}
