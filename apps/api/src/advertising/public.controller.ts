import { BadRequestException, Body, Controller, Get, HttpCode, Ip, NotFoundException, Param, Post, Query, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Prisma } from "@luxora/db";
import { buildUtmUrl } from "@luxora/shared";
import type { Response } from "express";
import { z } from "zod";
import { Public } from "../common/auth/decorators";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { addOptOut } from "./marketing.controller";

const SubmitBody = z.object({
  data: z.record(z.union([z.string().max(2000), z.number(), z.boolean()])),
  utmSource: z.string().max(100).optional(),
  utmMedium: z.string().max(100).optional(),
  utmCampaign: z.string().max(100).optional(),
});

interface FormField {
  key: string;
  type?: string;
  required?: boolean;
}

/**
 * No login needed: the storefront and landing pages call these. Kept small, rate
 * limited, and they only ever return published content.
 */
@Public()
@Controller("public")
export class PublicMarketingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get("lp/:slug")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async landingPage(@Param("slug") slug: string) {
    const page = await this.prisma.landingPage.findUnique({ where: { slug } });
    if (!page || page.status !== "PUBLISHED") throw new NotFoundException("Page not found");
    await this.prisma.landingPage.update({ where: { id: page.id }, data: { views: { increment: 1 } } });
    const pixels = await this.prisma.trackingPixel.findMany({ where: { isActive: true, adClientId: null }, select: { provider: true, pixelId: true } });
    return { slug: page.slug, title: page.title, locale: page.locale, blocks: page.blocks, formFields: page.formFields, thankYouMsg: page.thankYouMsg, pixels };
  }

  /** A form on a landing page: saves the answers, creates a CRM lead, credits the campaign. */
  @Post("lp/:slug/submit")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async submit(@Param("slug") slug: string, @Ip() ip: string, @Body(zod(SubmitBody)) body: z.infer<typeof SubmitBody>) {
    const page = await this.prisma.landingPage.findUnique({ where: { slug }, include: { campaign: true } });
    if (!page || page.status !== "PUBLISHED") throw new NotFoundException("Page not found");

    const fields = (page.formFields as FormField[] | null) ?? [];
    const str = (k: string) => (body.data[k] == null ? undefined : String(body.data[k]).trim() || undefined);
    const missing = fields.filter((f) => f.required && !str(f.key)).map((f) => f.key);
    if (missing.length) throw new BadRequestException({ message: "Please fill in all required fields", missing });
    const email = str("email");
    if (email && !z.string().email().safeParse(email).success) throw new BadRequestException("Please enter a valid email");
    const known = new Set(fields.map((f) => f.key));
    const data = fields.length ? Object.fromEntries(Object.entries(body.data).filter(([k]) => known.has(k))) : body.data;

    return this.prisma.$transaction(async (tx) => {
      const source = await tx.leadSource.upsert({ where: { name: "Landing page" }, update: {}, create: { name: "Landing page" } });
      const brands = str("interestedBrands");
      const lead = await tx.lead.create({
        data: {
          companyName: str("businessName") ?? str("companyName") ?? str("name") ?? "Website enquiry",
          contactName: str("contactName") ?? str("name"),
          email,
          phone: str("phone"),
          whatsapp: str("whatsapp") ?? str("phone"),
          countryCode: str("countryCode")?.toUpperCase().slice(0, 2),
          interestedBrands: brands ? brands.split(",").map((b) => b.trim()).filter(Boolean) : [],
          leadSourceId: source.id,
          campaignId: page.campaignId,
          landingPageId: page.id,
          utmSource: body.utmSource,
          utmMedium: body.utmMedium,
          utmCampaign: body.utmCampaign,
          ownerId: page.campaign?.ownerId,
        },
      });
      await tx.landingPageSubmission.create({
        data: { landingPageId: page.id, data: data as Prisma.InputJsonValue, utmSource: body.utmSource, utmMedium: body.utmMedium, utmCampaign: body.utmCampaign, ipAddress: ip, leadId: lead.id },
      });
      if (page.campaignId) {
        await tx.campaignAttribution.create({ data: { campaignId: page.campaignId, kind: "LEAD", refId: lead.id, touchpoint: body.utmSource ? "utm" : "landing_page" } });
      }
      if (lead.ownerId) {
        await this.notifications.notify({ userId: lead.ownerId, title: "New lead from a landing page", body: `${lead.companyName} via /lp/${page.slug}`, link: `/crm/leads/${lead.id}`, channels: ["IN_APP", "PUSH"] }, tx);
      }
      return { ok: true, message: page.thankYouMsg ?? "Thank you. Our team will contact you shortly." };
    });
  }

  /** Short tracking link: counts the click and sends the visitor on with UTM tags. */
  @Get("go/:code")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async go(@Param("code") code: string, @Res() res: Response) {
    const link = await this.prisma.utmLink.findUnique({ where: { shortCode: code } });
    if (!link) throw new NotFoundException("Link not found");
    await this.prisma.utmLink.update({ where: { id: link.id }, data: { clicks: { increment: 1 } } });
    res.redirect(302, buildUtmUrl(link.destination, { source: link.source, medium: link.medium, campaign: link.utmCampaign, content: link.content, term: link.term }));
  }

  /** Unsubscribe link in every email / WhatsApp / SMS. */
  @Post("unsubscribe")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async unsubscribe(@Body(zod(z.object({ channel: z.enum(["EMAIL", "WHATSAPP", "SMS"]), address: z.string().min(3).max(200) }))) body: { channel: "EMAIL" | "WHATSAPP" | "SMS"; address: string }) {
    await addOptOut(this.prisma, { ...body, reason: "Unsubscribe link" });
    return { ok: true };
  }

  /** Analytics pixels for the storefront. */
  @Get("pixels")
  pixels(@Query(zod(z.object({}).passthrough())) _q: unknown) {
    return this.prisma.trackingPixel.findMany({ where: { isActive: true, adClientId: null }, select: { provider: true, pixelId: true } });
  }
}
