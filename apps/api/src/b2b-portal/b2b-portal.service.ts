import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Customer, Prisma } from "@luxora/db";
import { d, parseCsv } from "@luxora/shared";
import { AuthUser } from "../common/auth/auth-user";
import { PrismaService, Tx } from "../common/prisma/prisma.service";
import { customerExposureAed } from "../sales/crm.controller";
import { PricingService } from "../sales/pricing.service";
import { SalesService } from "../sales/sales.service";
import { availableByVariant } from "../store/availability";

/** B2B customers see live availability as a number, capped here (beyond that, "100+"). */
export const AVAILABILITY_CAP = 100;
export const MAX_ORDER_LINES = 500;

/** What a trade customer may see of a product size: never cost, other tiers or minimum prices. */
const TRADE_VARIANT = {
  id: true,
  sku: true,
  barcode: true,
  sizeMl: true,
  packType: true,
  retailPriceAed: true, // the recommended shelf price (RRP), useful for shops
  product: { select: { id: true, slug: true, nameEn: true, nameAr: true, gender: true, concentration: true, brand: { select: { id: true, name: true } }, images: { select: { url: true }, take: 1, orderBy: { sortOrder: "asc" } } } },
} satisfies Prisma.ProductVariantSelect;

type TradeVariant = Prisma.ProductVariantGetPayload<{ select: typeof TRADE_VARIANT }>;

/** Sizes on the trade catalogue: active and published for B2B. */
const TRADE_WHERE: Prisma.ProductVariantWhereInput = { isActive: true, product: { isActive: true, isPublishedB2b: true, brand: { isActive: true } } };

export interface ResolvedLine {
  row: number;
  code: string;
  quantity: number;
  error?: "UNKNOWN_CODE" | "BAD_QUANTITY";
  shortBy?: number; // ordered more than is free now
  item?: ReturnType<B2bPortalService["tradeItem"]>;
}

/** The current trade line a customer can see: their price (list or tier), VAT, live stock. */
@Injectable()
export class B2bPortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly sales: SalesService,
  ) {}

  /** The signed-in user's own customer record. Everything in the portal is filtered by it. */
  async customerOf(me: AuthUser): Promise<Customer> {
    if (me.type !== "B2B_CUSTOMER" || !me.customerId) throw new ForbiddenException("This area is for LUXORA's trade customers");
    return this.prisma.customer.findUniqueOrThrow({ where: { id: me.customerId } });
  }

  tradeItem(v: TradeVariant, price: { unitPrice: string; vatRate: string }, available: number, breaks: { minQty: number; price: string }[]) {
    return {
      variantId: v.id,
      sku: v.sku,
      barcode: v.barcode,
      sizeMl: v.sizeMl,
      packType: v.packType,
      brand: v.product.brand.name,
      nameEn: v.product.nameEn,
      nameAr: v.product.nameAr,
      image: v.product.images[0]?.url ?? null,
      yourPriceAed: price.unitPrice,
      vatRate: price.vatRate,
      rrpAed: Number(v.retailPriceAed) > 0 ? v.retailPriceAed.toString() : null,
      priceBreaks: breaks,
      available: Math.min(available, AVAILABILITY_CAP),
      availableMore: available > AVAILABILITY_CAP,
    };
  }

  /** Price breaks from the customer's approved price list (quantity → price). */
  private async breaksFor(db: PrismaService | Tx, customer: Customer, variantIds: string[]) {
    if (!customer.priceListId || variantIds.length === 0) return new Map<string, { minQty: number; price: string }[]>();
    const items = await db.priceListItem.findMany({ where: { variantId: { in: variantIds }, priceList: { id: customer.priceListId, isApproved: true, isActive: true } }, orderBy: { minQty: "asc" } });
    const out = new Map<string, { minQty: number; price: string }[]>();
    items.forEach((i) => out.set(i.variantId, [...(out.get(i.variantId) ?? []), { minQty: i.minQty, price: i.price.toString() }]));
    return out;
  }

  /** Trade items for these sizes, priced for this customer at `quantities` (default 1 each). */
  async itemsFor(db: PrismaService | Tx, customer: Customer, variants: TradeVariant[], quantities?: Map<string, number>) {
    if (variants.length === 0) return [];
    const priced = await this.pricing.priceLines(db as Tx, customer, variants.map((v) => ({ variantId: v.id, quantity: quantities?.get(v.id) ?? 1 })));
    const available = await availableByVariant(db, variants.map((v) => v.id));
    const breaks = await this.breaksFor(db, customer, variants.map((v) => v.id));
    return variants.map((v, i) => this.tradeItem(v, priced.lines[i], available.get(v.id) ?? 0, (breaks.get(v.id) ?? []).filter((b) => b.minQty > 1)));
  }

  async catalogue(customer: Customer, q: { q?: string; brandId?: string; page: number; pageSize: number; inStock?: boolean }) {
    const where: Prisma.ProductVariantWhereInput = {
      ...TRADE_WHERE,
      ...(q.brandId ? { product: { ...(TRADE_WHERE.product as object), brandId: q.brandId } } : {}),
      ...(q.q
        ? { OR: [{ sku: { contains: q.q, mode: "insensitive" } }, { barcode: q.q }, { product: { nameEn: { contains: q.q, mode: "insensitive" } } }, { product: { nameAr: { contains: q.q } } }, { product: { brand: { name: { contains: q.q, mode: "insensitive" } } } }] }
        : {}),
    };
    if (q.inStock) {
      const free = await this.prisma.stockLevel.groupBy({ by: ["variantId"], where: { warehouse: { isActive: true, type: { not: "IN_TRANSIT" } } }, _sum: { onHand: true, reserved: true } });
      where.id = { in: free.filter((f) => (f._sum.onHand ?? 0) - (f._sum.reserved ?? 0) > 0).map((f) => f.variantId) };
    }
    const [variants, total] = await Promise.all([
      this.prisma.productVariant.findMany({ where, select: TRADE_VARIANT, orderBy: [{ product: { brand: { name: "asc" } } }, { product: { nameEn: "asc" } }, { sizeMl: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.productVariant.count({ where }),
    ]);
    return { items: await this.itemsFor(this.prisma, customer, variants), total, page: q.page, pageSize: q.pageSize };
  }

  /** Quick order / CSV lines: SKU or barcode + quantity → the trade item, with any problem per line. */
  async resolve(customer: Customer, lines: { code: string; quantity: number }[]): Promise<ResolvedLine[]> {
    if (lines.length > MAX_ORDER_LINES) throw new BadRequestException(`Up to ${MAX_ORDER_LINES} lines at a time`);
    const codes = [...new Set(lines.map((l) => l.code.trim()).filter(Boolean))];
    const variants = await this.prisma.productVariant.findMany({ where: { ...TRADE_WHERE, OR: [{ sku: { in: codes, mode: "insensitive" } }, { barcode: { in: codes } }] }, select: TRADE_VARIANT });
    const find = (code: string) => variants.find((v) => v.sku.toLowerCase() === code.toLowerCase() || v.barcode === code);
    const qty = new Map<string, number>();
    lines.forEach((l) => {
      const v = find(l.code.trim());
      if (v && Number.isInteger(l.quantity) && l.quantity > 0) qty.set(v.id, (qty.get(v.id) ?? 0) + l.quantity);
    });
    const items = await this.itemsFor(this.prisma, customer, variants, qty);
    return lines.map((l, i) => {
      const code = l.code.trim();
      const v = find(code);
      if (!v) return { row: i + 1, code, quantity: l.quantity, error: "UNKNOWN_CODE" as const };
      if (!Number.isInteger(l.quantity) || l.quantity <= 0) return { row: i + 1, code, quantity: l.quantity, error: "BAD_QUANTITY" as const };
      const item = items.find((x) => x.variantId === v.id)!;
      const free = item.availableMore ? Number.MAX_SAFE_INTEGER : item.available;
      const wanted = qty.get(v.id) ?? l.quantity;
      return { row: i + 1, code, quantity: l.quantity, item, ...(wanted > free ? { shortBy: wanted - free } : {}) };
    });
  }

  /** CSV text from Excel ("sku,quantity" with or without a header; a barcode works as the code). */
  parseOrderCsv(text: string): { code: string; quantity: number }[] {
    const trimmed = text.replace(/^﻿/, "").trim();
    if (!trimmed) throw new BadRequestException("The file is empty");
    const firstLine = trimmed.split(/\r?\n/)[0].toLowerCase();
    const hasHeader = /sku|code|barcode|qty|quantity/.test(firstLine);
    const csv = hasHeader ? trimmed : `sku,quantity\n${trimmed}`;
    const rows = parseCsv(csv.replace(/;/g, ","));
    const keyOf = (r: Record<string, string>, names: string[]) => Object.keys(r).find((k) => names.includes(k.trim().toLowerCase()));
    return rows
      .map((r) => {
        const codeKey = keyOf(r, ["sku", "code", "barcode", "item"]);
        const qtyKey = keyOf(r, ["quantity", "qty", "units"]);
        return { code: (codeKey ? r[codeKey] : "").trim(), quantity: Number((qtyKey ? r[qtyKey] : "").trim()) };
      })
      .filter((r) => r.code !== "" || !Number.isNaN(r.quantity));
  }

  // ---------- Cart (one per portal user, kept in the API) ----------
  private cartKey = (me: AuthUser) => `b2b:${me.id}`;

  async cart(me: AuthUser, customer: Customer) {
    const cart = await this.prisma.cart.findUnique({ where: { sessionKey: this.cartKey(me) }, include: { items: { orderBy: { id: "asc" } } } });
    const items = cart?.items ?? [];
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: items.map((i) => i.variantId) } }, select: { ...TRADE_VARIANT, isActive: true, product: { select: { ...TRADE_VARIANT.product.select, isActive: true, isPublishedB2b: true } } } });
    const orderable = variants.filter((v) => v.isActive && v.product.isActive && v.product.isPublishedB2b);
    const qty = new Map(items.map((i) => [i.variantId, i.quantity]));
    const tradeItems = await this.itemsFor(this.prisma, customer, orderable, qty);
    const lines = items.map((i) => {
      const item = tradeItems.find((t) => t.variantId === i.variantId);
      const free = item ? (item.availableMore ? Number.MAX_SAFE_INTEGER : item.available) : 0;
      return { variantId: i.variantId, quantity: i.quantity, item: item ?? null, problem: !item ? "UNAVAILABLE" : i.quantity > free ? "NOT_ENOUGH" : null };
    });
    const ok = lines.filter((l) => l.item);
    const priced = ok.length ? await this.pricing.priceLines(this.prisma as unknown as Tx, customer, ok.map((l) => ({ variantId: l.variantId, quantity: l.quantity }))) : null;
    const { exposure } = await customerExposureAed(this.prisma, customer.id);
    return {
      lines: lines.map((l) => ({ ...l, lineTotalAed: priced?.lines.find((p) => p.variantId === l.variantId)?.lineTotal ?? "0" })),
      totals: { subtotalAed: priced?.totals.net.toFixed(2) ?? "0.00", vatAed: priced?.totals.vat.toFixed(2) ?? "0.00", totalAed: priced?.totals.total.toFixed(2) ?? "0.00" },
      credit: customer.paymentTermsDays > 0 ? { limitAed: customer.creditLimitAed.toString(), availableAed: d(customer.creditLimitAed.toString()).minus(exposure).toFixed(2), termsDays: customer.paymentTermsDays } : null,
      canOrder: customer.status === "ACTIVE" && lines.length > 0 && lines.every((l) => !l.problem),
    };
  }

  /** Add lines (quick order, CSV, re-order) or set one line's quantity. Unknown codes are refused. */
  async addToCart(me: AuthUser, customer: Customer, lines: { variantId: string; quantity: number }[], mode: "add" | "set") {
    const ids = [...new Set(lines.map((l) => l.variantId))];
    const ok = await this.prisma.productVariant.findMany({ where: { id: { in: ids }, ...TRADE_WHERE }, select: { id: true } });
    if (ok.length !== ids.length) throw new NotFoundException("One of these items is not on the trade catalogue");
    const cart = await this.prisma.cart.upsert({ where: { sessionKey: this.cartKey(me) }, update: {}, create: { sessionKey: this.cartKey(me) } });
    for (const l of lines) {
      const existing = await this.prisma.cartItem.findUnique({ where: { cartId_variantId: { cartId: cart.id, variantId: l.variantId } } });
      const quantity = mode === "add" ? (existing?.quantity ?? 0) + l.quantity : l.quantity;
      if (quantity <= 0) await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id, variantId: l.variantId } });
      else await this.prisma.cartItem.upsert({ where: { cartId_variantId: { cartId: cart.id, variantId: l.variantId } }, update: { quantity }, create: { cartId: cart.id, variantId: l.variantId, quantity } });
    }
    return this.cart(me, customer);
  }

  async clearCart(me: AuthUser) {
    await this.prisma.cart.deleteMany({ where: { sessionKey: this.cartKey(me) } });
  }

  /**
   * Place the order from the cart: created as a B2B_PORTAL order at the customer's own prices
   * (never a price typed in by the customer), then confirmed by the same service the sales team
   * uses, so the credit limit and stock checks apply. If confirming fails (credit limit, stock),
   * the draft is removed and the cart is kept so the customer can change it.
   */
  async placeOrder(me: AuthUser, customer: Customer, input: { notes?: string; requiredBy?: Date; poNumber?: string }) {
    if (customer.status !== "ACTIVE") throw new ConflictException({ statusCode: 409, code: "ACCOUNT_NOT_ACTIVE", message: "Your account is not active for ordering yet. Please contact your LUXORA salesperson." });
    const cart = await this.prisma.cart.findUnique({ where: { sessionKey: this.cartKey(me) }, include: { items: true } });
    if (!cart || cart.items.length === 0) throw new BadRequestException("Your order is empty");
    const notes = [input.poNumber ? `Customer PO: ${input.poNumber}` : null, input.notes].filter(Boolean).join("\n") || undefined;
    const order = await this.prisma.$transaction((tx) =>
      this.sales.createOrder(tx, me, { customerId: customer.id, channel: "B2B_PORTAL", requiredBy: input.requiredBy, notes, lines: cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })) }),
    );
    try {
      const result = await this.sales.confirm(me, order.id);
      await this.clearCart(me);
      return { id: order.id, number: order.number, status: result.status, totalAed: order.totalAed.toString() };
    } catch (e) {
      await this.prisma.salesOrder.delete({ where: { id: order.id } });
      throw e;
    }
  }

  /** Copy a past order's lines into the cart; sizes no longer sold are listed, not added. */
  async reorder(me: AuthUser, customer: Customer, orderId: string) {
    const order = await this.prisma.salesOrder.findFirst({ where: { id: orderId, customerId: customer.id }, include: { lines: true } });
    if (!order) throw new NotFoundException("Order not found");
    const sellable = await this.prisma.productVariant.findMany({ where: { id: { in: order.lines.map((l) => l.variantId) }, ...TRADE_WHERE }, select: { id: true, sku: true } });
    const add = order.lines.filter((l) => sellable.some((s) => s.id === l.variantId)).map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
    const skipped = order.lines.filter((l) => !sellable.some((s) => s.id === l.variantId)).length;
    const cart = add.length ? await this.addToCart(me, customer, add, "add") : await this.cart(me, customer);
    return { cart, added: add.length, skipped };
  }

  /** The customer's price list as CSV (opens in Excel): their own price for every trade item. */
  async priceListCsv(customer: Customer) {
    const variants = await this.prisma.productVariant.findMany({ where: TRADE_WHERE, select: TRADE_VARIANT, orderBy: [{ product: { brand: { name: "asc" } } }, { product: { nameEn: "asc" } }, { sizeMl: "asc" }] });
    const items = await this.itemsFor(this.prisma, customer, variants);
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      // Quote, and stop Excel treating a cell as a formula
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const header = ["SKU", "Barcode", "Brand", "Product", "Size (ml)", "Pack", "Your price (AED, excl. VAT)", "VAT %", "Price breaks", "RRP (AED, incl. VAT)", "In stock"];
    const rows = items.map((i) => [i.sku, i.barcode, i.brand, i.nameEn, i.sizeMl, i.packType, i.yourPriceAed, i.vatRate, i.priceBreaks.map((b) => `${b.minQty}+: ${b.price}`).join(" | "), i.rrpAed, i.available > 0 ? "Yes" : "No"]);
    return "﻿" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
  }
}
