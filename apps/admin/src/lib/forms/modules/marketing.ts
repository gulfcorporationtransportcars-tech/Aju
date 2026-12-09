import type { ActionSpec, Field, FormSpec } from "../types";

export const CHANNELS = ["INSTAGRAM", "FACEBOOK", "TIKTOK", "SNAPCHAT", "GOOGLE_ADS", "YOUTUBE", "WHATSAPP", "EMAIL", "SMS", "INFLUENCER", "WEBSITE_BANNER", "NEWSLETTER", "OTHER"] as const;
export const MESSAGE_CHANNELS = ["EMAIL", "WHATSAPP", "SMS"] as const;
export const CAMPAIGN_STATUSES = ["DRAFT", "COMPLIANCE_CHECK", "PENDING_APPROVAL", "APPROVED", "LIVE", "PAUSED", "COMPLETED", "CANCELLED"] as const;
export const CREATIVE_TYPES = ["IMAGE", "VIDEO", "CAROUSEL", "STORY", "REEL", "BANNER", "TEXT_ONLY"] as const;
export const CREATIVE_STATUSES = ["DRAFT", "IN_REVIEW", "CHANGES_REQUESTED", "APPROVED", "LIVE", "ARCHIVED"] as const;
export const TONES = ["LUXURY", "RAMADAN_EID", "NATIONAL_DAY", "VALENTINES", "DSF", "WHITE_FRIDAY", "B2B_WHOLESALE"] as const;
export const PROMOTION_TYPES = ["PERCENT_OFF", "AMOUNT_OFF", "FLASH_SALE", "VOLUME_DISCOUNT", "FREE_SHIPPING", "BUNDLE", "BUY_X_GET_Y"] as const;
export const SEASON_KEYS = ["VALENTINES", "RAMADAN", "EID_AL_FITR", "MOTHERS_DAY", "EID_AL_ADHA", "BACK_TO_SCHOOL", "WHITE_FRIDAY", "NATIONAL_DAY", "DSF"] as const;
const EMIRATES = ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];
const CUSTOMER_TYPES = ["RETAILER", "SALON", "ONLINE_SELLER", "DISTRIBUTOR", "EXPORT_BUYER", "CORPORATE", "OTHER"];

const campaignFields: Field[] = [
  { name: "name", type: "text", required: true, wide: true },
  { name: "objective", type: "select", required: true, options: ["SALES", "LEADS", "AWARENESS", "TRAFFIC", "B2B_SIGNUPS", "ENGAGEMENT"] },
  { name: "audience", type: "select", options: ["BOTH", "B2B", "RETAIL"] },
  { name: "seasonTag", type: "select", options: SEASON_KEYS },
  { name: "startDate", type: "date" },
  { name: "endDate", type: "date" },
  { name: "budgetAed", type: "money" },
  { name: "targetMarkets", type: "tags", placeholder: "AE, SA, GCC", help: "targetMarkets" },
  { name: "description", type: "textarea" },
  { name: "brandIds", type: "multiselect", optionsFrom: "brands", help: "campaignBrands" },
  { name: "productIds", type: "multiselect", optionsFrom: "products", help: "campaignProducts" },
  { name: "channels", type: "lines", fields: [{ name: "channel", type: "select", options: CHANNELS, required: true }, { name: "budgetAed", type: "money" }] },
];

const creativeCopy: Field[] = [
  { name: "title", type: "text", required: true },
  { name: "type", type: "select", required: true, options: CREATIVE_TYPES },
  { name: "headlineEn", type: "text" },
  { name: "headlineAr", type: "text" },
  { name: "bodyEn", type: "textarea" },
  { name: "bodyAr", type: "textarea" },
  { name: "ctaEn", type: "text" },
  { name: "ctaAr", type: "text" },
  { name: "hashtags", type: "tags", help: "tags" },
  { name: "aiGenerated", type: "checkbox" },
  { name: "assets", type: "lines", help: "assets", fields: [{ name: "url", type: "url", required: true, ltr: true }, { name: "mimeType", type: "select", required: true, options: ["image/jpeg", "image/png", "image/webp", "video/mp4"] }, { name: "width", type: "number" }, { name: "height", type: "number" }] },
];

const influencerFields: Field[] = [
  { name: "name", type: "text", required: true },
  { name: "email", type: "email", ltr: true },
  { name: "phone", type: "tel", ltr: true },
  { name: "whatsapp", type: "tel", ltr: true },
  { name: "nationality", type: "text" },
  { name: "mediaPermitNo", type: "text", ltr: true, help: "mediaPermit" },
  { name: "mediaPermitExpiry", type: "date" },
  { name: "categories", type: "tags", help: "tags", placeholder: "fragrance, beauty, lifestyle" },
  { name: "ratesNote", type: "text" },
  { name: "isActive", type: "checkbox" },
  { name: "notes", type: "textarea" },
  { name: "profiles", type: "lines", fields: [{ name: "channel", type: "select", options: CHANNELS, required: true }, { name: "handle", type: "text", required: true, ltr: true }, { name: "url", type: "url", ltr: true }, { name: "followers", type: "number" }, { name: "engagementRate", type: "percent" }] },
];

const landingFields: Field[] = [
  { name: "title", type: "text", required: true },
  { name: "slug", type: "text", required: true, ltr: true, placeholder: "national-day-trade", help: "slug" },
  { name: "locale", type: "select", options: ["EN", "AR"] },
  { name: "campaignId", type: "select", optionsFrom: "campaigns" },
  { name: "thankYouMsg", type: "text", wide: true },
  {
    name: "blocks",
    type: "lines",
    required: true,
    help: "blocks",
    fields: [
      { name: "type", type: "select", required: true, options: ["hero", "text", "image", "video", "products", "brands", "form", "testimonials", "countdown", "faq", "cta"] },
      { name: "props.headline", type: "text", label: "headline" },
      { name: "props.text", type: "text", label: "text" },
      { name: "props.imageUrl", type: "url", label: "imageUrl", ltr: true },
      { name: "props.buttonText", type: "text", label: "buttonText" },
    ],
  },
  { name: "formFields", type: "lines", help: "formFields", fields: [{ name: "key", type: "text", required: true, ltr: true }, { name: "labelEn", type: "text", required: true }, { name: "labelAr", type: "text" }, { name: "type", type: "select", options: ["text", "email", "phone", "textarea", "select"] }, { name: "required", type: "checkbox" }] },
];

export const marketingForms = {
  // ---------- Campaigns ----------
  campaignCreate: { method: "POST", path: "/marketing/campaigns", redirect: "/marketing/campaigns/:rid", submit: "create", fields: campaignFields },
  campaignEdit: { method: "PATCH", path: "/marketing/campaigns/:id", fields: campaignFields, submit: "saveCampaign" },
  complianceRun: {
    method: "POST",
    path: "/marketing/campaigns/:id/compliance-check",
    submit: "runCheck",
    fields: [
      { name: "pricingNotMisleading", type: "checkbox", help: "pricingConfirm" },
      { name: "arabicCopyReviewed", type: "checkbox", help: "arabicConfirm" },
      { name: "notes", type: "text", wide: true },
    ],
  },
  spendRecord: {
    method: "POST",
    path: "/marketing/campaigns/:id/spend",
    submit: "recordSpend",
    fields: [
      { name: "channel", type: "select", required: true, optionsFrom: "campaignChannels" },
      { name: "date", type: "date", required: true },
      { name: "amountAed", type: "money", required: true },
      { name: "bankAccountId", type: "select", optionsFrom: "bankAccounts" },
      { name: "reference", type: "text", ltr: true, help: "spendReference" },
    ],
  },
  metricsAdd: {
    method: "POST",
    path: "/marketing/campaigns/:id/metrics",
    submit: "saveResults",
    fields: [
      {
        name: "rows",
        type: "lines",
        required: true,
        fields: [
          { name: "channel", type: "select", required: true, optionsFrom: "campaignChannels" },
          { name: "date", type: "date", required: true },
          { name: "impressions", type: "number" },
          { name: "clicks", type: "number" },
          { name: "leads", type: "number" },
          { name: "conversions", type: "number" },
          { name: "spendAed", type: "money" },
          { name: "revenueAed", type: "money" },
        ],
      },
    ],
  },
  metricsCsv: { method: "POST", path: "/marketing/campaigns/:id/metrics/import-csv", submit: "importCsv", fields: [{ name: "channel", type: "select", optionsFrom: "campaignChannels", help: "csvChannel" }, { name: "csv", type: "textarea", required: true, help: "csv" }] },
  attributionAdd: {
    method: "POST",
    path: "/marketing/campaigns/:id/attributions",
    submit: "creditCampaign",
    fields: [
      { name: "kind", type: "select", required: true, options: ["ORDER", "LEAD", "B2B_SIGNUP"] },
      { name: "refId", type: "text", required: true, ltr: true, help: "refId" },
      { name: "revenueAed", type: "money" },
      { name: "touchpoint", type: "text", placeholder: "coupon" },
    ],
  },
  utmCreate: {
    method: "POST",
    path: "/marketing/campaigns/:id/utm-links",
    submit: "createLink",
    fields: [
      { name: "destination", type: "url", required: true, ltr: true, wide: true, placeholder: "https://luxora.ae/brands/…" },
      { name: "source", type: "text", required: true, ltr: true, placeholder: "instagram" },
      { name: "medium", type: "text", required: true, ltr: true, placeholder: "paid_social" },
      { name: "content", type: "text", ltr: true },
    ],
  },
  // ---------- Creatives ----------
  creativeCreate: { method: "POST", path: "/marketing/creatives", redirect: "/marketing/creatives/:rid", submit: "create", fields: [{ name: "campaignId", type: "select", optionsFrom: "campaigns" }, ...creativeCopy] },
  creativeEdit: { method: "PATCH", path: "/marketing/creatives/:id", fields: creativeCopy },
  creativeComment: { method: "POST", path: "/marketing/creatives/:id/comments", submit: "addComment", fields: [{ name: "comment", type: "textarea", required: true }] },
  // ---------- Calendar & social ----------
  calendarCreate: {
    method: "POST",
    path: "/marketing/calendar",
    submit: "addToCalendar",
    fields: [
      { name: "title", type: "text", required: true },
      { name: "channel", type: "select", required: true, options: CHANNELS },
      { name: "scheduledAt", type: "datetime", required: true },
      { name: "status", type: "select", options: ["IDEA", "PLANNED", "IN_PRODUCTION", "SCHEDULED"] },
      { name: "campaignId", type: "select", optionsFrom: "campaigns" },
      { name: "assigneeId", type: "select", optionsFrom: "staffUsers" },
      { name: "notes", type: "text", wide: true },
    ],
  },
  seasonEdit: { method: "PATCH", path: "/marketing/seasons/:id", submit: "save", fields: [{ name: "startDate", type: "date", required: true }, { name: "endDate", type: "date", required: true }] },
  socialAccountCreate: {
    method: "POST",
    path: "/marketing/social-accounts",
    submit: "connectAccount",
    fields: [
      { name: "channel", type: "select", required: true, options: ["INSTAGRAM", "FACEBOOK", "TIKTOK", "SNAPCHAT", "YOUTUBE"] },
      { name: "name", type: "text", required: true, ltr: true, placeholder: "@luxora.perfumes" },
      { name: "externalId", type: "text", required: true, ltr: true, help: "externalId" },
    ],
  },
  socialPostCreate: {
    method: "POST",
    path: "/marketing/social-posts",
    submit: "schedulePost",
    fields: [
      { name: "socialAccountId", type: "select", required: true, optionsFrom: "socialAccounts" },
      { name: "campaignId", type: "select", optionsFrom: "liveCampaigns", help: "approvedOnly" },
      { name: "creativeId", type: "select", optionsFrom: "approvedCreatives" },
      { name: "scheduledAt", type: "datetime", required: true },
      { name: "caption", type: "textarea", required: true },
    ],
  },
  // ---------- Messages ----------
  segmentCreate: {
    method: "POST",
    path: "/marketing/segments",
    submit: "create",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "description", type: "text" },
      { name: "rules.audience", type: "select", required: true, options: ["B2B", "RETAIL"], label: "audience" },
      { name: "rules.customerTypes", type: "multiselect", options: CUSTOMER_TYPES, label: "customerTypes", help: "b2bOnly" },
      { name: "rules.emirates", type: "multiselect", options: EMIRATES, label: "emirates", help: "b2bOnly" },
      { name: "rules.priceTiers", type: "multiselect", options: ["A", "B", "C", "EXPORT", "CUSTOM"], label: "priceTiers", help: "b2bOnly" },
      { name: "rules.boughtBrandIds", type: "multiselect", optionsFrom: "brands", label: "boughtBrandIds" },
    ],
  },
  templateCreate: {
    method: "POST",
    path: "/marketing/templates",
    submit: "create",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "channel", type: "select", required: true, options: MESSAGE_CHANNELS },
      { name: "locale", type: "select", required: true, options: ["EN", "AR"] },
      { name: "subject", type: "text", help: "emailSubject" },
      { name: "waTemplateName", type: "text", ltr: true, help: "waTemplate" },
      { name: "body", type: "textarea", required: true, help: "templateBody" },
    ],
  },
  broadcastCreate: {
    method: "POST",
    path: "/marketing/broadcasts",
    submit: "create",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "channel", type: "select", required: true, options: MESSAGE_CHANNELS },
      { name: "segmentId", type: "select", required: true, optionsFrom: "segments" },
      { name: "templateId", type: "select", required: true, optionsFrom: "templates" },
      { name: "campaignId", type: "select", optionsFrom: "liveCampaigns", help: "approvedOnly" },
      { name: "scheduledAt", type: "datetime", help: "sendLater" },
    ],
  },
  optOutCreate: { method: "POST", path: "/marketing/opt-outs", submit: "addOptOut", fields: [{ name: "channel", type: "select", required: true, options: MESSAGE_CHANNELS }, { name: "address", type: "text", required: true, ltr: true }, { name: "reason", type: "text" }] },
  // ---------- Offers ----------
  promotionCreate: {
    method: "POST",
    path: "/marketing/promotions",
    submit: "create",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "type", type: "select", required: true, options: PROMOTION_TYPES },
      { name: "value", type: "decimal", help: "promotionValue" },
      { name: "appliesTo", type: "select", options: ["RETAIL", "B2B", "BOTH"] },
      { name: "minOrderAed", type: "money" },
      { name: "minQty", type: "number" },
      { name: "startsAt", type: "date", required: true },
      { name: "endsAt", type: "date", required: true },
      { name: "campaignId", type: "select", optionsFrom: "campaigns" },
    ],
  },
  // ---------- Landing pages & pixels ----------
  landingCreate: { method: "POST", path: "/marketing/landing-pages", redirect: "/marketing/landing-pages/:rid", submit: "create", fields: landingFields },
  landingEdit: { method: "PATCH", path: "/marketing/landing-pages/:id", fields: landingFields },
  pixelCreate: { method: "POST", path: "/marketing/pixels", submit: "addPixel", fields: [{ name: "provider", type: "select", required: true, options: ["META_PIXEL", "GA4", "TIKTOK_PIXEL", "SNAP_PIXEL", "GOOGLE_ADS"] }, { name: "pixelId", type: "text", required: true, ltr: true }] },
  // ---------- Influencers ----------
  influencerCreate: { method: "POST", path: "/marketing/influencers", redirect: "/marketing/influencers/:rid", submit: "create", fields: influencerFields },
  influencerEdit: { method: "PATCH", path: "/marketing/influencers/:id", fields: influencerFields },
  dealCreate: {
    method: "POST",
    path: "/marketing/influencers/deals",
    submit: "proposeDeal",
    fields: [
      { name: "influencerId", type: "hidden" },
      { name: "campaignId", type: "select", optionsFrom: "campaigns" },
      { name: "feeAed", type: "money" },
      { name: "deliverables", type: "lines", required: true, fields: [{ name: "channel", type: "select", required: true, options: CHANNELS }, { name: "type", type: "select", required: true, options: ["REEL", "POST", "STORY", "VIDEO", "LIVE"] }, { name: "qty", type: "number", required: true }, { name: "dueDate", type: "date" }] },
    ],
  },
  dealResults: { method: "PATCH", path: "/marketing/influencers/deals/:id/results", submit: "saveResults", fields: [{ name: "impressions", type: "number" }, { name: "clicks", type: "number" }, { name: "conversions", type: "number" }, { name: "revenueAed", type: "money" }] },
  giftSend: {
    method: "POST",
    path: "/marketing/influencers/:id/gifts",
    submit: "sendGift",
    fields: [{ name: "dealId", type: "select", optionsFrom: "deals" }, { name: "variantId", type: "select", required: true, optionsFrom: "variants" }, { name: "quantity", type: "number", required: true, min: 1 }, { name: "warehouseId", type: "select", optionsFrom: "warehouses" }],
  },
} satisfies Record<string, FormSpec>;

export const marketingActions = {
  campaignSubmit: { method: "POST", path: "/marketing/campaigns/:id/submit", label: "sendForApproval", tone: "primary" },
  campaignLaunch: { method: "POST", path: "/marketing/campaigns/:id/launch", label: "launch", tone: "primary", confirm: "launchCampaign" },
  campaignPause: { method: "POST", path: "/marketing/campaigns/:id/pause", label: "pause" },
  campaignComplete: { method: "POST", path: "/marketing/campaigns/:id/complete", label: "complete", confirm: "completeCampaign" },
  campaignCancel: { method: "POST", path: "/marketing/campaigns/:id/cancel", label: "cancel", tone: "danger", confirm: "cancelCampaign" },
  creativeSubmit: { method: "POST", path: "/marketing/creatives/:id/submit", label: "sendForReview", tone: "primary" },
  creativeNewVersion: { method: "POST", path: "/marketing/creatives/:id/versions", label: "newVersion", redirect: "/marketing/creatives/:rid" },
  creativeArchive: { method: "POST", path: "/marketing/creatives/:id/archive", label: "archive", tone: "danger", confirm: "archiveCreative" },
  calendarStatus: { method: "PATCH", path: "/marketing/calendar/:id", label: "changeStatus", fields: [{ name: "status", type: "select", required: true, options: ["IDEA", "PLANNED", "IN_PRODUCTION", "SCHEDULED", "PUBLISHED", "CANCELLED"] }] },
  socialPostCancel: { method: "POST", path: "/marketing/social-posts/:id/cancel", label: "cancel", tone: "danger" },
  socialPostPublished: { method: "POST", path: "/marketing/social-posts/:id/published", label: "markPublished", fields: [{ name: "externalPostId", type: "text", ltr: true }] },
  broadcastSend: {
    method: "POST",
    path: "/marketing/broadcasts/:id/send",
    label: "send",
    tone: "primary",
    confirm: "sendBroadcast",
    fields: [{ name: "vars.couponCode", type: "text", ltr: true, label: "couponCode" }, { name: "vars.brand", type: "text", label: "brand" }],
  },
  landingPublish: { method: "POST", path: "/marketing/landing-pages/:id/publish", label: "publish", tone: "primary" },
  landingUnpublish: { method: "POST", path: "/marketing/landing-pages/:id/unpublish", label: "unpublish", tone: "danger" },
  pixelDelete: { method: "DELETE", path: "/marketing/pixels/:id", label: "remove", tone: "danger" },
  dealSubmit: { method: "POST", path: "/marketing/influencers/deals/:id/submit", label: "sendForApproval", tone: "primary" },
  dealContent: { method: "POST", path: "/marketing/influencers/deals/:id/content-submitted", label: "contentReceived" },
  dealPublished: { method: "POST", path: "/marketing/influencers/deals/:id/published", label: "markPublished", tone: "primary", fields: [{ name: "postUrls", type: "tags", required: true, help: "postUrls" }] },
  dealCancel: { method: "POST", path: "/marketing/influencers/deals/:id/cancel", label: "cancel", tone: "danger", confirm: "cancelDeal" },
  dealPay: {
    method: "POST",
    path: "/marketing/influencers/deals/:id/pay",
    label: "payFee",
    tone: "primary",
    fields: [{ name: "method", type: "select", options: ["BANK_TRANSFER", "CASH", "CHEQUE", "CARD"] }, { name: "bankAccountId", type: "select", optionsFrom: "bankAccounts" }, { name: "reference", type: "text", ltr: true }],
  },
} satisfies Record<string, ActionSpec>;
