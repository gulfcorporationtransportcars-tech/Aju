import { Injectable, NotFoundException } from "@nestjs/common";
import { ComplianceItems, compliancePassed } from "@luxora/shared";
import { Tx } from "../common/prisma/prisma.service";

export interface ManualConfirmations {
  pricingNotMisleading: boolean; // the person checking confirms prices / "was" prices / discounts are true
  arabicCopyReviewed: boolean; // a person has read the Arabic copy
  notes?: string;
}

export interface ComplianceOutcome {
  items: ComplianceItems;
  passed: boolean;
  problems: string[];
}

/**
 * 8C: the checklist run before a campaign goes to the Manager. Four items are checked
 * automatically from the data; two need a person to confirm them.
 */
@Injectable()
export class ComplianceService {
  async evaluate(tx: Tx, campaignId: string, manual: ManualConfirmations, today: Date = new Date()): Promise<ComplianceOutcome> {
    const campaign = await tx.campaign.findUnique({
      where: { id: campaignId },
      include: {
        brands: { include: { brand: true } },
        products: { include: { product: { include: { variants: { include: { batches: { include: { documents: { where: { type: "SUPPLIER_INVOICE" } } } } } } } } } },
        creatives: { where: { status: { not: "ARCHIVED" } } },
        influencerDeals: { where: { status: { not: "CANCELLED" } }, include: { influencer: true } },
        promotions: true,
      },
    });
    if (!campaign) throw new NotFoundException("Campaign not found");
    const problems: string[] = [];
    const runsUntil = campaign.endDate && campaign.endDate > today ? campaign.endDate : today;

    // 1. Brand logo / trademark permission
    const noPermission = campaign.brands.filter((b) => !b.brand.adLogoPermission).map((b) => b.brand.name);
    if (noPermission.length) problems.push(`No permission to use these brands in ads: ${noPermission.join(", ")}`);

    // 2. "100% original" claims need supplier invoices on file for the stock being promoted
    const unproven = campaign.products
      .filter((cp) => !cp.product.variants.some((v) => v.batches.some((b) => b.authenticityVerified || b.documents.length > 0)))
      .map((cp) => cp.product.nameEn);
    if (unproven.length) problems.push(`No supplier invoice on file to prove these are original: ${unproven.join(", ")}`);

    // 3. Pricing: the checker confirms, and the system checks the promotions make sense
    const badPromos = campaign.promotions.filter(
      (p) => p.endsAt <= p.startsAt || (["PERCENT_OFF", "FLASH_SALE", "VOLUME_DISCOUNT"].includes(p.type) && (p.value == null || Number(p.value) <= 0 || Number(p.value) > 90)),
    );
    if (badPromos.length) problems.push(`Check these promotions (dates or discount look wrong): ${badPromos.map((p) => p.name).join(", ")}`);
    if (!manual.pricingNotMisleading) problems.push("Pricing has not been confirmed as accurate");

    // 4. Arabic copy: every creative with English copy needs Arabic copy, and a person has read it
    const missingArabic = campaign.creatives.filter((c) => (c.headlineEn || c.bodyEn) && !(c.headlineAr || c.bodyAr)).map((c) => c.title);
    if (missingArabic.length) problems.push(`These creatives have no Arabic copy: ${missingArabic.join(", ")}`);
    if (!manual.arabicCopyReviewed) problems.push("The Arabic copy has not been reviewed");

    // 5. Every influencer needs a UAE Media Council permit valid for the whole campaign
    const badPermits = campaign.influencerDeals
      .filter((dl) => !dl.influencer.mediaPermitNo || !dl.influencer.mediaPermitExpiry || dl.influencer.mediaPermitExpiry < runsUntil)
      .map((dl) => dl.influencer.name);
    if (badPermits.length) problems.push(`These influencers have no valid Media Council permit for the campaign dates: ${badPermits.join(", ")}`);

    // 6. LUXORA's own Media Council licence must be on file and valid
    const licence = await tx.document.findFirst({ where: { type: "MEDIA_COUNCIL_LICENCE", isCompanyDoc: true }, orderBy: { expiresOn: "desc" } });
    const licenceOk = !!licence && (!licence.expiresOn || licence.expiresOn >= runsUntil);
    if (!licenceOk) problems.push(licence ? "LUXORA's Media Council licence expires before the campaign ends" : "Upload LUXORA's Media Council licence to the document vault");

    const items: ComplianceItems = {
      brandPermissionOk: noPermission.length === 0,
      authenticityProofOk: unproven.length === 0,
      pricingNotMisleading: manual.pricingNotMisleading && badPromos.length === 0,
      arabicCopyReviewed: manual.arabicCopyReviewed && missingArabic.length === 0,
      influencerPermitsOk: badPermits.length === 0,
      companyMediaLicenceOk: licenceOk,
    };
    return { items, passed: compliancePassed(items), problems };
  }
}
