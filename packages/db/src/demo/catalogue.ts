/**
 * Demo catalogue: the 16 brands LUXORA trades and 30 products across them.
 *
 * Product names and notes are public facts about these fragrances. Prices are realistic
 * sample figures for the UAE market, not real price lists. No brand logos or product
 * photos are included: LUXORA must not use them without the brand owner's permission.
 * Barcodes use the GS1 "in-store" range (200…) so they can never clash with a real
 * product barcode.
 */

export type BrandKey =
  | "PDM" | "INI" | "AMO" | "BYR" | "EXN" | "KIL" | "TF" | "CHA"
  | "DIO" | "LV" | "HER" | "CRE" | "NIS" | "MEM" | "MIZ" | "PEN";

export interface DemoBrand {
  key: BrandKey;
  name: string;
  category: "DESIGNER" | "NICHE";
  originCountryCode: string;
  website: string;
  adLogoPermission: boolean;
  adPermissionNote: string;
  descriptionEn: string;
  descriptionAr: string;
}

const PERMISSION_LETTER = "Authorised distributor letter on file (demo data: replace with the real letter).";
const NO_PERMISSION = "No written permission yet: do not show this brand's logo or trademark in ads.";

export const DEMO_BRANDS: DemoBrand[] = [
  { key: "PDM", name: "Parfums de Marly", category: "NICHE", originCountryCode: "FR", website: "https://parfums-de-marly.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "French niche house inspired by the court of Louis XV.", descriptionAr: "دار عطور فرنسية فاخرة مستوحاة من بلاط الملك لويس الخامس عشر." },
  { key: "INI", name: "Initio", category: "NICHE", originCountryCode: "FR", website: "https://www.initio-parfums.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Parisian niche house known for bold oud and musk compositions.", descriptionAr: "دار عطور باريسية معروفة بتركيبات العود والمسك الجريئة." },
  { key: "AMO", name: "Amouage", category: "NICHE", originCountryCode: "OM", website: "https://amouage.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "The Gulf's best-known luxury perfume house, from Muscat.", descriptionAr: "أشهر دار عطور فاخرة في الخليج، من مسقط." },
  { key: "BYR", name: "Byredo", category: "NICHE", originCountryCode: "SE", website: "https://www.byredo.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Stockholm house with clean, modern fragrances.", descriptionAr: "دار من ستوكهولم بعطور عصرية ونقية." },
  { key: "EXN", name: "Ex Nihilo", category: "NICHE", originCountryCode: "FR", website: "https://www.ex-nihilo-paris.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Parisian haute parfumerie from rue Saint-Honoré.", descriptionAr: "عطور راقية من شارع سانت أونوريه في باريس." },
  { key: "KIL", name: "Kilian Paris", category: "NICHE", originCountryCode: "FR", website: "https://www.bykilian.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Luxury fragrances with a cocktail-bar spirit.", descriptionAr: "عطور فاخرة بروح عصرية جريئة." },
  { key: "TF", name: "Tom Ford", category: "DESIGNER", originCountryCode: "US", website: "https://www.tomfordbeauty.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Private Blend fragrances from the American designer.", descriptionAr: "مجموعة برايفت بلند من المصمم الأمريكي." },
  { key: "CHA", name: "Chanel", category: "DESIGNER", originCountryCode: "FR", website: "https://www.chanel.com", adLogoPermission: false, adPermissionNote: NO_PERMISSION, descriptionEn: "Iconic French fashion and fragrance house.", descriptionAr: "دار أزياء وعطور فرنسية عريقة." },
  { key: "DIO", name: "Dior", category: "DESIGNER", originCountryCode: "FR", website: "https://www.dior.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "French couture house with best-selling fragrances.", descriptionAr: "دار أزياء فرنسية راقية بعطور من الأكثر مبيعاً." },
  { key: "LV", name: "Louis Vuitton", category: "DESIGNER", originCountryCode: "FR", website: "https://www.louisvuitton.com", adLogoPermission: false, adPermissionNote: NO_PERMISSION, descriptionEn: "French luxury house; fragrances by Jacques Cavallier Belletrud.", descriptionAr: "دار فرنسية فاخرة؛ عطورها من ابتكار جاك كافالييه بيليترو." },
  { key: "HER", name: "Hermès", category: "DESIGNER", originCountryCode: "FR", website: "https://www.hermes.com", adLogoPermission: false, adPermissionNote: NO_PERMISSION, descriptionEn: "French luxury house with refined, understated fragrances.", descriptionAr: "دار فرنسية فاخرة بعطور راقية وهادئة." },
  { key: "CRE", name: "Creed", category: "NICHE", originCountryCode: "GB", website: "https://www.creedfragrances.co.uk", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Heritage house founded in London, famous for Aventus.", descriptionAr: "دار عريقة تأسست في لندن، اشتهرت بعطر أفينتوس." },
  { key: "NIS", name: "Nishane", category: "NICHE", originCountryCode: "TR", website: "https://www.nishane.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Istanbul house making extraits de parfum.", descriptionAr: "دار من إسطنبول متخصصة في خلاصات العطور." },
  { key: "MEM", name: "Memo Paris", category: "NICHE", originCountryCode: "FR", website: "https://www.memoparis.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Travel-inspired fragrances from Paris.", descriptionAr: "عطور مستوحاة من السفر، من باريس." },
  { key: "MIZ", name: "Mizensir", category: "NICHE", originCountryCode: "CH", website: "https://www.mizensir.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "Geneva house of master perfumer Alberto Morillas.", descriptionAr: "دار جنيف لصانع العطور ألبرتو موريّاس." },
  { key: "PEN", name: "Penhaligon's", category: "NICHE", originCountryCode: "GB", website: "https://www.penhaligons.com", adLogoPermission: true, adPermissionNote: PERMISSION_LETTER, descriptionEn: "British perfumer since 1870, with playful storytelling.", descriptionAr: "صانع عطور بريطاني منذ عام 1870." },
];

export const DEMO_FAMILIES: { nameEn: string; nameAr: string }[] = [
  { nameEn: "Woody", nameAr: "خشبي" },
  { nameEn: "Amber", nameAr: "عنبري" },
  { nameEn: "Floral", nameAr: "زهري" },
  { nameEn: "Fresh", nameAr: "منعش" },
  { nameEn: "Aromatic", nameAr: "عطري" },
  { nameEn: "Gourmand", nameAr: "حلو" },
  { nameEn: "Leather", nameAr: "جلدي" },
  { nameEn: "Fruity", nameAr: "فاكهي" },
];

export const DEMO_NOTES: Record<string, string> = {
  Bergamot: "برغموت", Apple: "تفاح", Lavender: "خزامى", Vanilla: "فانيليا", Cardamom: "هيل",
  Rose: "ورد", Lychee: "ليتشي", Oud: "عود", Musk: "مسك", Amber: "عنبر", Sandalwood: "صندل",
  Patchouli: "باتشولي", Pineapple: "أناناس", Birch: "بتولا", Leather: "جلد", Tobacco: "تبغ",
  "Tonka bean": "حبوب التونكا", "Pink pepper": "فلفل وردي", Jasmine: "ياسمين", Iris: "سوسن",
  Cedar: "أرز", Saffron: "زعفران", Incense: "بخور", Cinnamon: "قرفة", Ambroxan: "أمبروكسان",
  Peach: "خوخ", Grapefruit: "جريب فروت", "Black tea": "شاي أسود", Juniper: "عرعر", Peony: "فاوانيا",
  "Orange blossom": "زهر البرتقال", Tuberose: "مسك الروم", Vetiver: "فيتيفر", Mandarin: "يوسفي",
  Lemon: "ليمون", Neroli: "نيرولي", Benzoin: "لبان جاوي", Plum: "برقوق", Pepper: "فلفل",
  "Tobacco leaf": "ورق التبغ", Cognac: "كونياك", Praline: "برالين", Fig: "تين", Myrrh: "مر",
};

export interface DemoProduct {
  /** Short code used in SKUs and batch numbers, unique across the catalogue. */
  code: string;
  brand: BrandKey;
  nameEn: string;
  nameAr: string;
  concentration: "PARFUM" | "EXTRAIT" | "EDP" | "EDT";
  gender: "MEN" | "WOMEN" | "UNISEX";
  sizeMl: number;
  /** Storefront price in AED, VAT included. Wholesale tiers are worked out from it. */
  retailAed: number;
  family: string;
  notes: { top: string[]; heart: string[]; base: string[] };
  launchYear: number;
  /** Also stock a tester (unboxed demonstration bottle) of the same size. */
  tester?: boolean;
}

export const DEMO_PRODUCTS: DemoProduct[] = [
  { code: "PDM-LAY", brand: "PDM", nameEn: "Layton", nameAr: "لايتون", concentration: "EDP", gender: "MEN", sizeMl: 125, retailAed: 1150, family: "Amber", notes: { top: ["Apple", "Bergamot"], heart: ["Lavender", "Jasmine"], base: ["Vanilla", "Cardamom"] }, launchYear: 2016, tester: true },
  { code: "PDM-DEL", brand: "PDM", nameEn: "Delina", nameAr: "ديلينا", concentration: "EDP", gender: "WOMEN", sizeMl: 75, retailAed: 1150, family: "Floral", notes: { top: ["Lychee", "Bergamot"], heart: ["Rose", "Peony"], base: ["Vanilla", "Musk"] }, launchYear: 2017, tester: true },
  { code: "PDM-PEG", brand: "PDM", nameEn: "Pegasus", nameAr: "بيغاسوس", concentration: "EDP", gender: "MEN", sizeMl: 125, retailAed: 1150, family: "Amber", notes: { top: ["Bergamot"], heart: ["Jasmine", "Lavender"], base: ["Vanilla", "Sandalwood"] }, launchYear: 2011 },
  { code: "INI-OFG", brand: "INI", nameEn: "Oud for Greatness", nameAr: "عود فور غريتنس", concentration: "EDP", gender: "UNISEX", sizeMl: 90, retailAed: 1350, family: "Woody", notes: { top: ["Saffron"], heart: ["Lavender"], base: ["Oud", "Musk", "Patchouli"] }, launchYear: 2018, tester: true },
  { code: "INI-SIE", brand: "INI", nameEn: "Side Effect", nameAr: "سايد إفكت", concentration: "EDP", gender: "UNISEX", sizeMl: 90, retailAed: 1250, family: "Amber", notes: { top: ["Cinnamon"], heart: ["Tobacco"], base: ["Vanilla", "Benzoin"] }, launchYear: 2016 },
  { code: "AMO-INT", brand: "AMO", nameEn: "Interlude Man", nameAr: "إنترلود مان", concentration: "EDP", gender: "MEN", sizeMl: 100, retailAed: 1350, family: "Amber", notes: { top: ["Bergamot", "Pepper"], heart: ["Incense", "Myrrh"], base: ["Oud", "Leather", "Sandalwood"] }, launchYear: 2012, tester: true },
  { code: "AMO-REF", brand: "AMO", nameEn: "Reflection Man", nameAr: "ريفلكشن مان", concentration: "EDP", gender: "MEN", sizeMl: 100, retailAed: 1290, family: "Floral", notes: { top: ["Neroli", "Pink pepper"], heart: ["Jasmine", "Iris"], base: ["Sandalwood", "Cedar", "Vetiver"] }, launchYear: 2007 },
  { code: "BYR-GYP", brand: "BYR", nameEn: "Gypsy Water", nameAr: "جيبسي ووتر", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1000, family: "Woody", notes: { top: ["Bergamot", "Lemon", "Juniper"], heart: ["Incense"], base: ["Sandalwood", "Vanilla"] }, launchYear: 2008 },
  { code: "BYR-BAL", brand: "BYR", nameEn: "Bal d'Afrique", nameAr: "بال دافريك", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1000, family: "Floral", notes: { top: ["Bergamot", "Lemon"], heart: ["Jasmine"], base: ["Vetiver", "Musk", "Cedar"] }, launchYear: 2009 },
  { code: "EXN-FLN", brand: "EXN", nameEn: "Fleur Narcotique", nameAr: "فلور نركوتيك", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1050, family: "Floral", notes: { top: ["Bergamot", "Lychee"], heart: ["Peony", "Jasmine"], base: ["Musk"] }, launchYear: 2014, tester: true },
  { code: "KIL-ANG", brand: "KIL", nameEn: "Angels' Share", nameAr: "آنجلز شير", concentration: "EDP", gender: "UNISEX", sizeMl: 50, retailAed: 1100, family: "Gourmand", notes: { top: ["Cognac"], heart: ["Cinnamon", "Tonka bean"], base: ["Praline", "Vanilla", "Sandalwood"] }, launchYear: 2020 },
  { code: "KIL-LDB", brand: "KIL", nameEn: "Love, Don't Be Shy", nameAr: "لوف دونت بي شاي", concentration: "EDP", gender: "WOMEN", sizeMl: 50, retailAed: 1100, family: "Gourmand", notes: { top: ["Neroli", "Bergamot"], heart: ["Orange blossom", "Jasmine"], base: ["Vanilla", "Musk"] }, launchYear: 2007 },
  { code: "TF-OUW", brand: "TF", nameEn: "Oud Wood", nameAr: "عود وود", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1220, family: "Woody", notes: { top: ["Cardamom", "Pepper"], heart: ["Oud", "Sandalwood"], base: ["Vetiver", "Tonka bean", "Amber"] }, launchYear: 2007, tester: true },
  { code: "TF-TOV", brand: "TF", nameEn: "Tobacco Vanille", nameAr: "توباكو فانيل", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1220, family: "Amber", notes: { top: ["Tobacco leaf"], heart: ["Tonka bean", "Cinnamon"], base: ["Vanilla", "Benzoin"] }, launchYear: 2007 },
  { code: "CHA-BDC", brand: "CHA", nameEn: "Bleu de Chanel", nameAr: "بلو دي شانيل", concentration: "EDP", gender: "MEN", sizeMl: 100, retailAed: 640, family: "Woody", notes: { top: ["Grapefruit", "Lemon"], heart: ["Pink pepper", "Jasmine"], base: ["Sandalwood", "Cedar", "Amber"] }, launchYear: 2014 },
  { code: "CHA-COM", brand: "CHA", nameEn: "Coco Mademoiselle", nameAr: "كوكو مدموزيل", concentration: "EDP", gender: "WOMEN", sizeMl: 100, retailAed: 690, family: "Floral", notes: { top: ["Bergamot", "Mandarin"], heart: ["Rose", "Jasmine"], base: ["Patchouli", "Vetiver", "Vanilla"] }, launchYear: 2001 },
  { code: "DIO-SAU", brand: "DIO", nameEn: "Sauvage", nameAr: "سوفاج", concentration: "EDP", gender: "MEN", sizeMl: 100, retailAed: 560, family: "Aromatic", notes: { top: ["Bergamot"], heart: ["Lavender", "Pepper"], base: ["Ambroxan", "Vanilla"] }, launchYear: 2018, tester: true },
  { code: "DIO-MID", brand: "DIO", nameEn: "Miss Dior", nameAr: "مس ديور", concentration: "EDP", gender: "WOMEN", sizeMl: 100, retailAed: 620, family: "Floral", notes: { top: ["Mandarin", "Pink pepper"], heart: ["Rose", "Peony"], base: ["Musk", "Vanilla"] }, launchYear: 2021 },
  { code: "LV-IMA", brand: "LV", nameEn: "Imagination", nameAr: "إيماجيناسيون", concentration: "EDP", gender: "MEN", sizeMl: 100, retailAed: 1600, family: "Fresh", notes: { top: ["Bergamot", "Neroli"], heart: ["Cinnamon", "Black tea"], base: ["Ambroxan", "Incense"] }, launchYear: 2021 },
  { code: "LV-OMN", brand: "LV", nameEn: "Ombre Nomade", nameAr: "أومبر نوماد", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1600, family: "Woody", notes: { top: ["Rose", "Saffron"], heart: ["Incense", "Benzoin"], base: ["Oud", "Amber"] }, launchYear: 2018 },
  { code: "HER-TDH", brand: "HER", nameEn: "Terre d'Hermès", nameAr: "تير دي هيرمس", concentration: "EDT", gender: "MEN", sizeMl: 100, retailAed: 480, family: "Woody", notes: { top: ["Grapefruit", "Mandarin"], heart: ["Pepper"], base: ["Vetiver", "Cedar", "Benzoin"] }, launchYear: 2006 },
  { code: "HER-TWI", brand: "HER", nameEn: "Twilly d'Hermès", nameAr: "تويلي دي هيرمس", concentration: "EDP", gender: "WOMEN", sizeMl: 85, retailAed: 520, family: "Floral", notes: { top: ["Mandarin"], heart: ["Tuberose", "Jasmine"], base: ["Sandalwood"] }, launchYear: 2017 },
  { code: "CRE-AVE", brand: "CRE", nameEn: "Aventus", nameAr: "أفينتوس", concentration: "EDP", gender: "MEN", sizeMl: 100, retailAed: 1450, family: "Fruity", notes: { top: ["Pineapple", "Bergamot", "Apple"], heart: ["Birch", "Patchouli", "Jasmine"], base: ["Musk", "Amber", "Vanilla"] }, launchYear: 2010, tester: true },
  { code: "CRE-SMW", brand: "CRE", nameEn: "Silver Mountain Water", nameAr: "سيلفر ماونتن ووتر", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1290, family: "Fresh", notes: { top: ["Bergamot", "Mandarin"], heart: ["Black tea"], base: ["Musk", "Sandalwood"] }, launchYear: 1995 },
  { code: "NIS-HAC", brand: "NIS", nameEn: "Hacivat", nameAr: "هاجيفات", concentration: "EXTRAIT", gender: "UNISEX", sizeMl: 100, retailAed: 950, family: "Fruity", notes: { top: ["Pineapple", "Grapefruit", "Bergamot"], heart: ["Jasmine", "Cedar"], base: ["Patchouli", "Oud"] }, launchYear: 2017 },
  { code: "NIS-ANI", brand: "NIS", nameEn: "Ani", nameAr: "آني", concentration: "EXTRAIT", gender: "UNISEX", sizeMl: 100, retailAed: 950, family: "Gourmand", notes: { top: ["Bergamot", "Cardamom"], heart: ["Pink pepper", "Cinnamon"], base: ["Vanilla", "Benzoin", "Sandalwood"] }, launchYear: 2019 },
  { code: "MEM-AFL", brand: "MEM", nameEn: "African Leather", nameAr: "أفريكان ليذر", concentration: "EDP", gender: "UNISEX", sizeMl: 75, retailAed: 1150, family: "Leather", notes: { top: ["Saffron", "Cardamom"], heart: ["Leather", "Patchouli"], base: ["Oud", "Vetiver"] }, launchYear: 2017 },
  { code: "MIZ-PFO", brand: "MIZ", nameEn: "Perfect Oud", nameAr: "بيرفكت عود", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1100, family: "Woody", notes: { top: ["Saffron"], heart: ["Rose"], base: ["Oud", "Amber", "Musk"] }, launchYear: 2016 },
  { code: "PEN-HAL", brand: "PEN", nameEn: "Halfeti", nameAr: "هالفيتي", concentration: "EDP", gender: "UNISEX", sizeMl: 100, retailAed: 1150, family: "Amber", notes: { top: ["Grapefruit", "Cardamom", "Saffron"], heart: ["Rose", "Jasmine"], base: ["Oud", "Leather", "Tonka bean"] }, launchYear: 2015 },
  { code: "PEN-TLG", brand: "PEN", nameEn: "The Tragedy of Lord George", nameAr: "تراجيدي أوف لورد جورج", concentration: "EDP", gender: "MEN", sizeMl: 75, retailAed: 1050, family: "Woody", notes: { top: ["Juniper", "Mandarin"], heart: ["Iris", "Tonka bean"], base: ["Amber", "Sandalwood"] }, launchYear: 2016 },
];

/** Round to the nearest 5 dirhams. */
const round5 = (n: number) => Math.round(n / 5) * 5;

/**
 * Price ladder for a variant, worked out from the storefront price:
 * tier A (best customers) 55%, tier B +4%, tier C +8%, minimum selling price 5% under A,
 * cost about 72% of A, export price in USD at the 3.6725 peg.
 */
export function priceLadder(retailAed: number, tester = false) {
  const retail = tester ? round5(retailAed * 0.85) : retailAed;
  const a = round5(retail * 0.55);
  return {
    retailPriceAed: retail,
    wholesaleAAed: a,
    wholesaleBAed: round5(a * 1.04),
    wholesaleCAed: round5(a * 1.08),
    minSellingPriceAed: round5(a * 0.95),
    costAed: round5(a * 0.72),
    exportPriceUsd: Math.round(a / 3.6725),
  };
}

/** EAN-13 with a correct check digit, in the GS1 in-store range (starts with 200). */
export function demoBarcode(n: number): string {
  const body = `200${String(n).padStart(9, "0")}`;
  const sum = body.split("").reduce((s, ch, i) => s + Number(ch) * (i % 2 === 0 ? 1 : 3), 0);
  return body + ((10 - (sum % 10)) % 10);
}

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
