/**
 * The AI content assistant. `CopyProvider` is the seam for a real language model:
 * set one up in AdvertisingModule (e.g. the Claude API with a key from the environment)
 * and it replaces the built-in template writer. The template writer needs no network
 * and always produces usable English + Arabic drafts, so the feature works offline.
 * Every draft still goes through a person and the compliance check before it is used.
 */
export type CopyTone = "LUXURY" | "RAMADAN_EID" | "NATIONAL_DAY" | "VALENTINES" | "DSF" | "WHITE_FRIDAY" | "B2B_WHOLESALE";

export interface CopyRequest {
  tone: CopyTone;
  language: "EN" | "AR";
  channel?: string | null;
  productName?: string | null;
  brandName?: string | null;
  notes?: string[]; // fragrance notes, e.g. ["oud", "rose", "amber"]
  offer?: string | null; // e.g. "20% off with code EID20"
  audience?: "B2B" | "RETAIL" | "BOTH";
}

export interface CopyDraft {
  headline: string;
  body: string;
  cta: string;
  hashtags: string[];
}

export interface CopyProvider {
  readonly name: string;
  write(req: CopyRequest, variants: number): Promise<CopyDraft[]>;
}

const EN: Record<CopyTone, { headlines: string[]; openers: string[]; cta: string; tags: string[] }> = {
  LUXURY: { headlines: ["Wear the extraordinary", "A signature, not a scent", "Crafted for the few"], openers: ["Discover", "Indulge in", "Make an entrance with"], cta: "Shop now", tags: ["luxuryperfume", "nichefragrance", "dubai"] },
  RAMADAN_EID: { headlines: ["Gifts that linger beyond Eid", "Eid Mubarak, beautifully", "Share the scent of celebration"], openers: ["Celebrate with", "Gift your loved ones", "This Eid, choose"], cta: "Order your Eid gifts", tags: ["eidmubarak", "ramadankareem", "eidgifts"] },
  NATIONAL_DAY: { headlines: ["Proud of the UAE, in every note", "Celebrate Eid Al Etihad in style", "Unity has a signature"], openers: ["Celebrate the nation with", "Mark the day with", "Honour the spirit of the Union with"], cta: "Shop the National Day edit", tags: ["uaenationalday", "eidaletihad", "proudlyuae"] },
  VALENTINES: { headlines: ["Say it with a scent", "Love, bottled", "A gift they'll remember"], openers: ["Surprise them with", "Fall for", "Share"], cta: "Find the perfect gift", tags: ["valentines", "giftforher", "giftforhim"] },
  DSF: { headlines: ["Dubai Shopping Festival offers are here", "The DSF edit", "Festival prices on icons"], openers: ["Save on", "Treat yourself to", "Don't miss"], cta: "Shop DSF deals", tags: ["dsf", "dubaishoppingfestival", "mydubai"] },
  WHITE_FRIDAY: { headlines: ["White Friday: icons for less", "Our biggest offers of the year", "Limited time, legendary scents"], openers: ["Grab", "Save on", "Stock up on"], cta: "Shop White Friday", tags: ["whitefriday", "perfumedeals", "uaedeals"] },
  B2B_WHOLESALE: { headlines: ["Authentic niche brands, wholesale prices", "Stock what your clients ask for", "Your trusted perfume wholesaler in Dubai"], openers: ["Order", "Add to your shelves:", "Now in stock:"], cta: "Request the wholesale price list", tags: ["perfumewholesale", "dubaiwholesale", "nicheperfume"] },
};

const AR: Record<CopyTone, { headlines: string[]; openers: string[]; cta: string; tags: string[] }> = {
  LUXURY: { headlines: ["تألّق بالاستثنائي", "بصمة لا تُنسى", "صُنع للقلة"], openers: ["اكتشف", "استمتع بـ", "اصنع حضورك مع"], cta: "تسوّق الآن", tags: ["عطور_فاخرة", "عطور_نيش", "دبي"] },
  RAMADAN_EID: { headlines: ["هدايا يبقى عبيرها بعد العيد", "عيد مبارك بأجمل العطور", "شاركوا عطر الفرح"], openers: ["احتفل مع", "أهدِ أحبّاءك", "في هذا العيد اختر"], cta: "اطلب هدايا العيد", tags: ["عيد_مبارك", "رمضان_كريم", "هدايا_العيد"] },
  NATIONAL_DAY: { headlines: ["فخر الإمارات في كل نفحة", "احتفل بعيد الاتحاد بأناقة", "للاتحاد بصمة"], openers: ["احتفل بالوطن مع", "اجعل اليوم مميزاً مع", "كرّم روح الاتحاد مع"], cta: "تسوّق مجموعة عيد الاتحاد", tags: ["عيد_الاتحاد", "اليوم_الوطني", "الإمارات"] },
  VALENTINES: { headlines: ["عبّر بعطر", "حبٌّ في زجاجة", "هدية لا تُنسى"], openers: ["فاجئ من تحب بـ", "تعلّق بـ", "شارك"], cta: "اختر الهدية المثالية", tags: ["عيد_الحب", "هدايا", "عطور"] },
  DSF: { headlines: ["عروض مهرجان دبي للتسوق وصلت", "مختارات المهرجان", "أسعار المهرجان على أشهر العطور"], openers: ["وفّر على", "دلّل نفسك بـ", "لا تفوّت"], cta: "تسوّق عروض المهرجان", tags: ["مهرجان_دبي_للتسوق", "دبي", "عروض"] },
  WHITE_FRIDAY: { headlines: ["الجمعة البيضاء: عطور أيقونية بأسعار أقل", "أكبر عروض السنة", "لفترة محدودة"], openers: ["احصل على", "وفّر على", "تزوّد بـ"], cta: "تسوّق الجمعة البيضاء", tags: ["الجمعة_البيضاء", "عروض_العطور", "الإمارات"] },
  B2B_WHOLESALE: { headlines: ["ماركات نيش أصلية بأسعار الجملة", "وفّر ما يطلبه عملاؤك", "موزّع العطور الموثوق في دبي"], openers: ["اطلب", "أضف إلى رفوفك:", "متوفر الآن:"], cta: "اطلب قائمة أسعار الجملة", tags: ["عطور_بالجملة", "جملة_دبي", "عطور_نيش"] },
};

/** Built-in writer: fills tested bilingual phrases with the product, brand, notes and offer. */
export class TemplateCopyProvider implements CopyProvider {
  readonly name = "luxora-template-v1";

  async write(req: CopyRequest, variants: number): Promise<CopyDraft[]> {
    const lang = req.language === "AR" ? AR : EN;
    const t = lang[req.tone];
    const subject = [req.brandName, req.productName].filter(Boolean).join(" ") || (req.language === "AR" ? "مجموعتنا من العطور الأصلية" : "our collection of authentic fragrances");
    const notes = req.notes?.length ? (req.language === "AR" ? ` بنفحات ${req.notes.join(" و")}` : ` with notes of ${req.notes.join(", ")}`) : "";
    const original = req.language === "AR" ? "أصلي 100% مع فاتورة المورّد." : "100% original, backed by supplier invoices.";
    const from = req.language === "AR" ? "من لوكسورا، دبي." : "From LUXORA, Dubai.";
    const offer = req.offer ? ` ${req.offer}.` : "";
    const brandTag = req.brandName ? [req.brandName.toLowerCase().replace(/[^a-z0-9]+/g, "")] : [];
    const n = Math.min(Math.max(variants, 1), t.headlines.length);
    return Array.from({ length: n }, (_, i) => ({
      headline: t.headlines[i],
      body: `${t.openers[i % t.openers.length]} ${subject}${notes}.${offer} ${original} ${from}`.replace(/\s+/g, " ").trim(),
      cta: t.cta,
      hashtags: [...t.tags, ...brandTag, "luxora"],
    }));
  }
}
