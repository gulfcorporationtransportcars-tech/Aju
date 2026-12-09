/**
 * The activities on LUXORA's SHAMS licence and the parts of LUXORA Hub that rely on each.
 * Shown on the Manager dashboard so it is clear the business stays within its licence.
 */
export const LICENSED_ACTIVITY_MODULES: { activity: string; activityAr: string; modules: string[] }[] = [
  { activity: "Wholesale of perfumery, cosmetics, beauty products and soaps", activityAr: "تجارة الجملة في العطور ومستحضرات التجميل ومنتجات التجميل والصابون", modules: ["catalogue", "inventory", "purchasing", "sales", "b2b"] },
  { activity: "Non-specialized wholesale trade", activityAr: "تجارة الجملة غير المتخصصة", modules: ["sales", "b2b"] },
  { activity: "General trading", activityAr: "التجارة العامة", modules: ["purchasing", "sales", "shipping"] },
  { activity: "Retail sale of watches, clocks and jewellery", activityAr: "البيع بالتجزئة للساعات والمجوهرات", modules: ["catalogue", "store"] },
  { activity: "Retail sale of products over the internet", activityAr: "البيع بالتجزئة عبر الإنترنت", modules: ["store", "marketing"] },
  { activity: "Online advertising", activityAr: "الإعلان عبر الإنترنت", modules: ["marketing", "influencers"] },
  { activity: "Advertising agency", activityAr: "وكالة إعلانات", modules: ["agency", "client-portal"] },
];
