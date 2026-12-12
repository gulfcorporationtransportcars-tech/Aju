/**
 * Company & Oman regulatory profile — the single source of truth for every
 * letterhead, invoice, receipt and login screen. Never hard-code these values
 * anywhere else.
 */
export const COMPANY = {
  name_ar: 'درواس الحديثة ش م م',
  name_en: 'Darwas Al Hadithah LLC',
  shortName_ar: 'درواس الحديثة',
  shortName_en: 'Darwas Al Hadithah',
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

export interface Branch {
  id: string;
  name_ar: string;
  name_en: string;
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
    name_ar: 'المقر الرئيسي — صور',
    name_en: 'Head Office — Sur',
    address_ar: 'صور، محافظة جنوب الشرقية، ص.ب: 60، الرمز البريدي: 111',
    address_en: 'Sur, South Al Sharqiyah Governorate, P.O. Box 60, P.C. 111',
    isHeadOffice: true,
  },
  {
    id: 'BR1-MAWALEH',
    name_ar: 'فرع مسقط (الفرع 1) — الموالح الجنوبية',
    name_en: 'Muscat Branch (Branch 1) — South Al Mawaleh',
    address_ar: 'الموالح الجنوبية، ولاية السيب، محافظة مسقط',
    address_en: 'South Al Mawaleh, Al Seeb, Muscat Governorate',
    license: 'L3326069',
    poa: '46442634',
    activityCode: '561007',
  },
] as const;

export const HQ_BRANCH_ID = 'HQ-SUR';
export const MUSCAT_BRANCH_ID = 'BR1-MAWALEH';

export function getBranch(id: string): Branch | undefined {
  return BRANCHES.find((b) => b.id === id);
}
