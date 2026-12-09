import { Controller, Get, NotFoundException, Param, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Prisma } from "@luxora/db";
import { d } from "@luxora/shared";
import { z } from "zod";
import { Public } from "../common/auth/decorators";
import { toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { availableByVariant, LOW_STOCK_AT } from "./availability";

const GENDERS = ["MEN", "WOMEN", "UNISEX"] as const;
const CONCENTRATIONS = ["PARFUM", "EXTRAIT", "EDP", "EDT", "EDC", "BODY_MIST", "OIL", "OTHER"] as const;

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
  q: z.string().trim().min(1).max(100).optional(),
  brand: z.string().max(100).optional(), // brand slug
  gender: z.enum(GENDERS).optional(),
  concentration: z.enum(CONCENTRATIONS).optional(),
  family: z.string().max(40).optional(), // fragrance family id
  note: z.string().max(40).optional(), // note id
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(["featured", "newest", "price_asc", "price_desc", "name"]).default("featured"),
});
type ListQuery = z.infer<typeof ListQuery>;

/**
 * What the shop may show. Only retail prices: cost, wholesale tiers, minimum prices and export
 * prices are never selected, so they can't leak into a public response.
 */
const SHOP_VARIANT = {
  where: { isActive: true, retailPriceAed: { gt: 0 } },
  select: { id: true, sku: true, sizeMl: true, packType: true, retailPriceAed: true, compareAtPriceAed: true },
  orderBy: [{ sizeMl: "asc" }, { retailPriceAed: "asc" }],
} satisfies Prisma.Product$variantsArgs;

const CARD = {
  id: true,
  slug: true,
  nameEn: true,
  nameAr: true,
  gender: true,
  concentration: true,
  createdAt: true,
  brand: { select: { name: true, slug: true } },
  images: { select: { url: true, altEn: true, altAr: true }, orderBy: { sortOrder: "asc" }, take: 1 },
  variants: SHOP_VARIANT,
} satisfies Prisma.ProductSelect;

type CardRow = Prisma.ProductGetPayload<{ select: typeof CARD }>;

/** Products the shop sells: active, published online, from an active brand, with a retail price. */
const shopWhere = (extra: Prisma.ProductWhereInput = {}): Prisma.ProductWhereInput => ({
  isActive: true,
  isPublishedOnline: true,
  brand: { isActive: true },
  variants: { some: { isActive: true, retailPriceAed: { gt: 0 } } },
  ...extra,
});

function toCard(p: CardRow, available: Map<string, number>) {
  const cheapest = [...p.variants].sort((a, b) => Number(a.retailPriceAed) - Number(b.retailPriceAed))[0];
  return {
    slug: p.slug,
    nameEn: p.nameEn,
    nameAr: p.nameAr,
    gender: p.gender,
    concentration: p.concentration,
    brand: p.brand,
    image: p.images[0] ?? null,
    fromPriceAed: cheapest?.retailPriceAed.toString() ?? null,
    compareAtPriceAed: cheapest?.compareAtPriceAed && d(cheapest.compareAtPriceAed.toString()).greaterThan(cheapest.retailPriceAed.toString()) ? cheapest.compareAtPriceAed.toString() : null,
    sizes: [...new Set(p.variants.map((v) => v.sizeMl).filter((s): s is number => s != null))],
    inStock: p.variants.some((v) => (available.get(v.id) ?? 0) > 0),
  };
}

/** The online shop's catalogue. No login; rate limited; published products only. */
@Public()
@Controller("store")
@Throttle({ default: { limit: 240, ttl: 60_000 } })
export class StoreCatalogueController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("brands")
  async brands() {
    const brands = await this.prisma.brand.findMany({
      where: { isActive: true, products: { some: shopWhere() } },
      select: { name: true, slug: true, category: true, logoUrl: true, descriptionEn: true, descriptionAr: true, _count: { select: { products: { where: shopWhere() } } } },
      orderBy: { name: "asc" },
    });
    return brands.map(({ _count, ...b }) => ({ ...b, productCount: _count.products }));
  }

  @Get("brands/:slug")
  async brand(@Param("slug") slug: string) {
    const b = await this.prisma.brand.findFirst({ where: { slug, isActive: true }, select: { name: true, slug: true, category: true, logoUrl: true, descriptionEn: true, descriptionAr: true, originCountryCode: true } });
    if (!b) throw new NotFoundException("Brand not found");
    return b;
  }

  /** Choices for the shop's filters, from what is actually on sale. */
  @Get("filters")
  async filters() {
    const products = await this.prisma.product.findMany({
      where: shopWhere(),
      select: { gender: true, concentration: true, fragranceFamily: { select: { id: true, nameEn: true, nameAr: true } }, variants: { ...SHOP_VARIANT, select: { retailPriceAed: true } } },
    });
    const prices = products.flatMap((p) => p.variants.map((v) => Number(v.retailPriceAed)));
    const families = new Map<string, { id: string; nameEn: string; nameAr: string | null }>();
    products.forEach((p) => p.fragranceFamily && families.set(p.fragranceFamily.id, p.fragranceFamily));
    return {
      brands: await this.brands(),
      genders: GENDERS.filter((g) => products.some((p) => p.gender === g)),
      concentrations: CONCENTRATIONS.filter((c) => products.some((p) => p.concentration === c)),
      families: [...families.values()].sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
      price: { min: prices.length ? Math.floor(Math.min(...prices)) : 0, max: prices.length ? Math.ceil(Math.max(...prices)) : 0 },
    };
  }

  @Get("products")
  async products(@Query(zod(ListQuery)) q: ListQuery) {
    const priceRange = q.minPrice != null || q.maxPrice != null ? { retailPriceAed: { gt: 0, ...(q.minPrice != null ? { gte: q.minPrice } : {}), ...(q.maxPrice != null ? { lte: q.maxPrice } : {}) } } : {};
    const where = shopWhere({
      brand: { isActive: true, ...(q.brand ? { slug: q.brand } : {}) },
      gender: q.gender,
      concentration: q.concentration,
      fragranceFamilyId: q.family,
      ...(q.note ? { notes: { some: { noteId: q.note } } } : {}),
      variants: { some: { isActive: true, retailPriceAed: { gt: 0 }, ...priceRange } },
      ...(q.q
        ? {
            OR: [
              { nameEn: { contains: q.q, mode: "insensitive" } },
              { nameAr: { contains: q.q } },
              { brand: { name: { contains: q.q, mode: "insensitive" } } },
              { notes: { some: { note: { nameEn: { contains: q.q, mode: "insensitive" } } } } },
            ],
          }
        : {}),
    });
    // A shop catalogue is hundreds of products, so sorting by price is done here after one query
    const rows = await this.prisma.product.findMany({ where, select: CARD });
    const available = await availableByVariant(this.prisma, rows.flatMap((r) => r.variants.map((v) => v.id)));
    const cards = rows.map((r) => ({ card: toCard(r, available), createdAt: r.createdAt }));
    const price = (c: (typeof cards)[number]) => Number(c.card.fromPriceAed ?? 0);
    const sorters: Record<ListQuery["sort"], (a: (typeof cards)[number], b: (typeof cards)[number]) => number> = {
      featured: (a, b) => Number(b.card.inStock) - Number(a.card.inStock) || b.createdAt.getTime() - a.createdAt.getTime(),
      newest: (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
      price_asc: (a, b) => price(a) - price(b),
      price_desc: (a, b) => price(b) - price(a),
      name: (a, b) => a.card.nameEn.localeCompare(b.card.nameEn),
    };
    cards.sort(sorters[q.sort]);
    const start = (q.page - 1) * q.pageSize;
    return toPage(
      cards.slice(start, start + q.pageSize).map((c) => c.card),
      cards.length,
      q,
    );
  }

  @Get("products/:slug")
  async product(@Param("slug") slug: string) {
    const p = await this.prisma.product.findFirst({
      where: shopWhere({ slug }),
      select: {
        ...CARD,
        kind: true,
        descriptionEn: true,
        descriptionAr: true,
        launchYear: true,
        perfumer: true,
        seoTitleEn: true,
        seoTitleAr: true,
        seoDescriptionEn: true,
        seoDescriptionAr: true,
        updatedAt: true,
        brandId: true,
        brand: { select: { name: true, slug: true, category: true } },
        fragranceFamily: { select: { id: true, nameEn: true, nameAr: true } },
        images: { select: { url: true, altEn: true, altAr: true }, orderBy: { sortOrder: "asc" } },
        notes: { select: { layer: true, note: { select: { id: true, nameEn: true, nameAr: true } } } },
        reviews: { where: { isApproved: true }, select: { rating: true, title: true, body: true, createdAt: true, user: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 20 },
        variants: { ...SHOP_VARIANT, select: { ...SHOP_VARIANT.select, barcode: true } },
      },
    });
    if (!p) throw new NotFoundException("Product not found");
    const available = await availableByVariant(this.prisma, p.variants.map((v) => v.id));
    const pyramid = (layer: "TOP" | "HEART" | "BASE") => p.notes.filter((n) => n.layer === layer).map((n) => n.note);
    const related = await this.prisma.product.findMany({ where: shopWhere({ brandId: p.brandId, id: { not: p.id } }), select: CARD, take: 4, orderBy: { createdAt: "desc" } });
    const relatedAvailable = await availableByVariant(this.prisma, related.flatMap((r) => r.variants.map((v) => v.id)));
    const ratings = p.reviews.map((r) => r.rating);
    const { reviews, notes: _n, brandId: _b, createdAt: _c, variants, ...rest } = p;
    return {
      ...rest,
      notes: { top: pyramid("TOP"), heart: pyramid("HEART"), base: pyramid("BASE") },
      variants: variants.map((v) => {
        const qty = available.get(v.id) ?? 0;
        return {
          id: v.id,
          sku: v.sku,
          barcode: v.barcode,
          sizeMl: v.sizeMl,
          packType: v.packType,
          retailPriceAed: v.retailPriceAed.toString(),
          compareAtPriceAed: v.compareAtPriceAed && d(v.compareAtPriceAed.toString()).greaterThan(v.retailPriceAed.toString()) ? v.compareAtPriceAed.toString() : null,
          inStock: qty > 0,
          lowStock: qty > 0 && qty <= LOW_STOCK_AT,
        };
      }),
      reviews: {
        count: ratings.length,
        average: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
        // First name only: reviewers' full names stay private
        items: reviews.map((r) => ({ rating: r.rating, title: r.title, body: r.body, createdAt: r.createdAt, name: r.user.fullName.split(" ")[0] })),
      },
      related: related.map((r) => toCard(r, relatedAvailable)),
    };
  }

  /** Everything the sitemap needs. */
  @Get("sitemap")
  async sitemap() {
    const [products, brands] = await Promise.all([
      this.prisma.product.findMany({ where: shopWhere(), select: { slug: true, updatedAt: true } }),
      this.prisma.brand.findMany({ where: { isActive: true, products: { some: shopWhere() } }, select: { slug: true, updatedAt: true } }),
    ]);
    return { products, brands };
  }
}
