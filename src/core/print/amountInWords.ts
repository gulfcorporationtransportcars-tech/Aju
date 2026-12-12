/**
 * Amount in words for Omani Rial documents ("tafqeet"), in English and Arabic.
 *
 *   amountInWords(1234500, 'en') → "One thousand two hundred thirty-four Omani Rials and five hundred Baisa only"
 *   amountInWords(1234500, 'ar') → "فقط ألف ومئتان وأربعة وثلاثون ريالاً عُمانياً وخمسمئة بيسة لا غير"
 *
 * The Arabic follows the grammar of the number and its counted noun:
 *  - 1 and 2 use the singular / dual noun itself (ريال عُماني واحد، ريالان عُمانيان);
 *  - 3–10 take the opposite gender and a plural noun (ثلاثة ريالات، ثلاث بيسات);
 *  - 11–99 take an accusative singular noun (أحد عشر ريالاً، إحدى عشرة بيسة);
 *  - round hundreds / thousands / millions take a genitive singular noun and
 *    lose the dual ending before it (مئتا ريال، ألفا ريال، مليونا ريال);
 *  - thousands and millions are themselves counted nouns (ألف، ألفان، ثلاثة آلاف، أحد عشر ألفاً).
 */
import { COMPANY } from '@/core/company';
import { BAISA_PER_OMR, formatOMR, roundBaisa } from '@/core/money';
import type { Baisa, Lang } from '@/core/types';

/** Split a non-negative integer into groups of three digits, lowest group first. */
function groupsOf(value: number): number[] {
  const groups: number[] = [];
  let rest = value;
  do {
    groups.push(rest % 1000);
    rest = Math.floor(rest / 1000);
  } while (rest > 0);
  return groups;
}

/* --------------------------------- English -------------------------------- */

const EN_SMALL = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
] as const;
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'] as const;
const EN_SCALES = ['', 'thousand', 'million', 'billion', 'trillion'] as const;

function enBelowThousand(value: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  if (hundreds) parts.push(`${EN_SMALL[hundreds]} hundred`);
  if (rest) {
    if (rest < 20) parts.push(EN_SMALL[rest]!);
    else {
      const unit = rest % 10;
      const tens = EN_TENS[Math.floor(rest / 10)]!;
      parts.push(unit ? `${tens}-${EN_SMALL[unit]}` : tens);
    }
  }
  return parts.join(' ');
}

function enCardinal(value: number): string {
  if (value === 0) return EN_SMALL[0];
  const groups = groupsOf(value);
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i]!;
    if (!group) continue;
    parts.push(i ? `${enBelowThousand(group)} ${EN_SCALES[i]}` : enBelowThousand(group));
  }
  return parts.join(' ');
}

function englishWords(whole: number, fraction: number, negative: boolean): string {
  const unit = COMPANY.currency.name_en;
  const subunit = COMPANY.currency.subunit_en;
  const parts: string[] = [];
  if (whole > 0 || fraction === 0) parts.push(`${enCardinal(whole)} ${whole === 1 ? unit : `${unit}s`}`);
  if (fraction > 0) parts.push(`${enCardinal(fraction)} ${subunit}`);
  const sentence = `${negative ? 'minus ' : ''}${parts.join(' and ')} only`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/* --------------------------------- Arabic --------------------------------- */

type Gender = 'm' | 'f';

/** Number words 1–10 as used with a masculine / feminine counted noun. */
const AR_UNITS: Record<Gender, readonly string[]> = {
  m: ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة'],
  f: ['', 'واحدة', 'اثنتان', 'ثلاث', 'أربع', 'خمس', 'ست', 'سبع', 'ثمانٍ', 'تسع', 'عشر'],
};
/** 11–19. */
const AR_TEENS: Record<Gender, readonly string[]> = {
  m: ['أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'],
  f: ['إحدى عشرة', 'اثنتا عشرة', 'ثلاث عشرة', 'أربع عشرة', 'خمس عشرة', 'ست عشرة', 'سبع عشرة', 'ثماني عشرة', 'تسع عشرة'],
};
const AR_TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'] as const;
const AR_HUNDREDS = ['', 'مئة', 'مئتان', 'ثلاثمئة', 'أربعمئة', 'خمسمئة', 'ستمئة', 'سبعمئة', 'ثمانمئة', 'تسعمئة'] as const;
const AR_AND = ' و';

/** The inflected forms a counted noun takes after a number. */
interface ArNoun {
  gender: Gender;
  /** Exactly one: ريال عُماني واحد — or just ألف for a scale word. */
  one: string;
  /** Exactly two (dual): ريالان عُمانيان، ألفان. */
  two: string;
  /** Dual directly before its own counted noun: ألفا (ريال). */
  twoConstruct?: string;
  /** After 3–10: ريالات عُمانية، آلاف. */
  plural: string;
  /** After 11–99: ريالاً عُمانياً، ألفاً. */
  accusative: string;
  /** After 11–99 and directly before its own counted noun: ألف (ريال). */
  accusativeConstruct?: string;
  /** After round hundreds and above: (مئة) ريال عُماني، (مئة) ألف. */
  singular: string;
  /** "…and one more" after a round number: (مئة ريال عُماني و) ريال واحد. */
  oneMore: string;
  /** "…and two more" after a round number: (مئة ريال عُماني و) ريالان. */
  twoMore: string;
  twoMoreConstruct?: string;
}

const RIAL: ArNoun = {
  gender: 'm',
  one: 'ريال عُماني واحد',
  two: 'ريالان عُمانيان',
  plural: 'ريالات عُمانية',
  accusative: 'ريالاً عُمانياً',
  singular: 'ريال عُماني',
  oneMore: 'ريال واحد',
  twoMore: 'ريالان',
};

const BAISA: ArNoun = {
  gender: 'f',
  one: 'بيسة واحدة',
  two: 'بيستان',
  plural: 'بيسات',
  accusative: 'بيسة',
  singular: 'بيسة',
  oneMore: 'بيسة واحدة',
  twoMore: 'بيستان',
};

function scaleNoun(singular: string, dual: string, plural: string): ArNoun {
  const dualConstruct = dual.slice(0, -1); // ألفان → ألفا
  return {
    gender: 'm',
    one: singular,
    two: dual,
    twoConstruct: dualConstruct,
    plural,
    accusative: `${singular}اً`,
    accusativeConstruct: singular,
    singular,
    oneMore: singular,
    twoMore: dual,
    twoMoreConstruct: dualConstruct,
  };
}

/** Thousand, million, billion, trillion — index = three-digit group position. */
const AR_SCALES: readonly (ArNoun | null)[] = [
  null,
  scaleNoun('ألف', 'ألفان', 'آلاف'),
  scaleNoun('مليون', 'مليونان', 'ملايين'),
  scaleNoun('مليار', 'ملياران', 'مليارات'),
  scaleNoun('تريليون', 'تريليونان', 'تريليونات'),
];

/** 1–99. `construct` = the number is directly followed by the noun it counts. */
function arBelowHundred(value: number, gender: Gender, construct: boolean): string {
  if (value <= 10) {
    // ثماني بيسات (before the noun) but ثمانٍ وعشرون بيسة (inside a compound).
    if (value === 8 && gender === 'f' && construct) return 'ثماني';
    return AR_UNITS[gender][value]!;
  }
  if (value < 20) return AR_TEENS[gender][value - 11]!;
  const unit = value % 10;
  const tens = AR_TENS[Math.floor(value / 10)]!;
  if (!unit) return tens;
  const unitWord = gender === 'f' && unit === 1 ? 'إحدى' : AR_UNITS[gender][unit]!;
  return `${unitWord}${AR_AND}${tens}`;
}

/** 1–999. */
function arBelowThousand(value: number, gender: Gender, construct: boolean): string {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts: string[] = [];
  // مئتا ريال — the dual drops its final noon before the counted noun.
  if (hundreds) parts.push(hundreds === 2 && rest === 0 && construct ? 'مئتا' : AR_HUNDREDS[hundreds]!);
  if (rest) parts.push(arBelowHundred(rest, gender, construct));
  return parts.join(AR_AND);
}

/**
 * The bare number, e.g. 1,234 → ألف ومئتان وأربعة وثلاثون. `gender` is the
 * gender of the noun being counted; `construct` says the number is directly
 * followed by that noun.
 */
function arCardinal(value: number, gender: Gender, construct: boolean): string {
  const groups = groupsOf(value);
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i]!;
    if (!group) continue;
    const isLast = groups.slice(0, i).every((g) => g === 0);
    const scale = AR_SCALES[i];
    parts.push(scale ? arCount(group, scale, construct && isLast) : arBelowThousand(group, gender, construct));
  }
  return parts.join(AR_AND);
}

/** A number together with the noun it counts, e.g. 3 → ثلاثة ريالات عُمانية. */
function arCount(value: number, noun: ArNoun, construct = false): string {
  if (value === 1) return noun.one;
  if (value === 2) return (construct && noun.twoConstruct) || noun.two;
  const tail = value % 100;
  if (tail === 0) return `${arCardinal(value, noun.gender, true)} ${noun.singular}`;
  // 101, 1,002 … read as "a hundred rials and one rial" — the numerals 1 and 2 never take a counted noun.
  if (tail === 1) return `${arCardinal(value - 1, noun.gender, true)} ${noun.singular}${AR_AND}${noun.oneMore}`;
  if (tail === 2) {
    const two = (construct && noun.twoMoreConstruct) || noun.twoMore;
    return `${arCardinal(value - 2, noun.gender, true)} ${noun.singular}${AR_AND}${two}`;
  }
  if (tail <= 10) return `${arCardinal(value, noun.gender, true)} ${noun.plural}`;
  const accusative = (construct && noun.accusativeConstruct) || noun.accusative;
  return `${arCardinal(value, noun.gender, false)} ${accusative}`;
}

function arabicWords(whole: number, fraction: number, negative: boolean): string {
  const parts: string[] = [];
  if (whole > 0) parts.push(arCount(whole, RIAL));
  else if (fraction === 0) parts.push(`صفر ${RIAL.singular}`);
  if (fraction > 0) parts.push(arCount(fraction, BAISA));
  return `فقط ${negative ? 'سالب ' : ''}${parts.join(AR_AND)} لا غير`;
}

/* ---------------------------------- public -------------------------------- */

/** Largest whole-rial value the scale words cover (999 trillion). */
const MAX_WHOLE = 1e15 - 1;

/**
 * Spell an amount of baisa out in words, as printed under the total of an
 * Omani invoice, payment voucher or cheque.
 */
export function amountInWords(baisa: Baisa, lang: Lang): string {
  const value = Number.isFinite(baisa) ? roundBaisa(baisa) : 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / BAISA_PER_OMR);
  // Beyond the range of the scale words (and of exact integer baisa) fall back to figures.
  if (!Number.isSafeInteger(abs) || whole > MAX_WHOLE) return formatOMR(value, lang);
  const fraction = abs % BAISA_PER_OMR;
  return lang === 'ar' ? arabicWords(whole, fraction, value < 0) : englishWords(whole, fraction, value < 0);
}
