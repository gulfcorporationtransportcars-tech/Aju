import { BadGatewayException, BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@luxora/db";
import { BatchPick, calcRetailOrder, d, RETAIL_MAX_QTY_PER_ITEM, RetailTotals } from "@luxora/shared";
import { AuthUser } from "../common/auth/auth-user";
import { PrismaService, Tx } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { NumberingService } from "../core/numbering/numbering.service";
import { ACC } from "../finance/ledger/accounts";
import { LedgerService } from "../finance/ledger/ledger.service";
import { checkCoupon } from "../advertising/marketing.controller";
import { SalesService } from "../sales/sales.service";
import { StockService } from "../trading/inventory/stock.service";
import { availableByVariant } from "./availability";
import { PAYMENT_PROVIDER, PaymentProvider } from "./payments";

/** A cart key comes from the web shop's httpOnly cookie: long and random. */
export const CART_KEY = /^[A-Za-z0-9_-]{32,128}$/;

export interface CheckoutInput {
  contact: { firstName: string; lastName?: string; email: string; phone: string };
  address: { line1: string; line2?: string; area?: string; city: string; emirate: string };
  paymentMethod: "COD" | "ONLINE";
  giftWrap: boolean;
  giftMessage?: string;
  marketingOptIn: boolean;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

/** A product size the shop may sell: active, published online, with a retail price. */
const SELLABLE: Prisma.ProductVariantWhereInput = { isActive: true, retailPriceAed: { gt: 0 }, product: { isActive: true, isPublishedOnline: true, brand: { isActive: true } } };

const CART_VARIANT = {
  select: {
    id: true,
    sku: true,
    sizeMl: true,
    packType: true,
    retailPriceAed: true,
    compareAtPriceAed: true,
    isActive: true,
    product: { select: { slug: true, nameEn: true, nameAr: true, isActive: true, isPublishedOnline: true, brand: { select: { name: true, slug: true, isActive: true } }, images: { select: { url: true, altEn: true, altAr: true }, orderBy: { sortOrder: "asc" as const }, take: 1 } } },
  },
} as const;

/** What a shopper may see of their order: no costs, batches or staff notes. */
export const SHOPPER_ORDER = {
  number: true,
  status: true,
  paymentStatus: true,
  orderDate: true,
  subtotal: true,
  discount: true,
  shippingFee: true,
  vatAmount: true,
  total: true,
  isCashOnDelivery: true,
  giftWrap: true,
  giftMessage: true,
  shippingAddress: true,
  coupon: { select: { code: true } },
  lines: { select: { quantity: true, unitPrice: true, discountPct: true, vatRate: true, lineTotal: true, variant: { select: { id: true, sku: true, sizeMl: true, packType: true, product: { select: { slug: true, nameEn: true, nameAr: true, brand: { select: { name: true } } } } } } } },
} satisfies Prisma.SalesOrderSelect;

@Injectable()
export class StoreService {
  private readonly logger = new Logger("Store");

  constructor(
    private readonly prisma: PrismaService,
    private readonly sales: SalesService,
    private readonly stock: StockService,
    private readonly ledger: LedgerService,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider,
  ) {}

  private key(key: string | undefined): string {
    if (!key || !CART_KEY.test(key)) throw new BadRequestException("Cart key missing");
    return key;
  }

  private async cartFor(db: PrismaService | Tx, key: string) {
    return db.cart.findUnique({ where: { sessionKey: key }, include: { items: { include: { variant: CART_VARIANT }, orderBy: { id: "asc" } } } });
  }

  /** The cart with today's prices, stock and totals. Lines that can't be bought are flagged, not hidden. */
  async view(rawKey: string | undefined, db: PrismaService | Tx = this.prisma) {
    const key = this.key(rawKey);
    const cart = await this.cartFor(db, key);
    if (!cart) return this.shape([], null, calcRetailOrder([]), null);
    const available = await availableByVariant(db, cart.items.map((i) => i.variantId));
    const lines = cart.items.map((i) => {
      const v = i.variant;
      const sellable = v.isActive && Number(v.retailPriceAed) > 0 && v.product.isActive && v.product.isPublishedOnline && v.product.brand.isActive;
      const qty = available.get(v.id) ?? 0;
      const problem = !sellable ? "UNAVAILABLE" : qty === 0 ? "OUT_OF_STOCK" : qty < i.quantity ? "NOT_ENOUGH" : null;
      return { variantId: v.id, quantity: i.quantity, available: Math.min(qty, RETAIL_MAX_QTY_PER_ITEM), problem, variant: v };
    });
    const buyable = lines.filter((l) => !l.problem);
    const itemsIncl = buyable.reduce((s, l) => s.plus(d(l.variant.retailPriceAed.toString()).times(l.quantity)), d(0));
    let coupon: { code: string; valid: boolean; reason?: string; discountAed: string; freeShipping: boolean; promotionId?: string } | null = null;
    if (cart.couponCode) {
      const c = await checkCoupon(db as PrismaService, cart.couponCode, itemsIncl.toFixed(2), "RETAIL");
      coupon = { code: cart.couponCode, valid: c.valid, reason: "reason" in c ? c.reason : undefined, discountAed: c.discountAed, freeShipping: "freeShipping" in c ? !!c.freeShipping : false, promotionId: "promotion" in c ? c.promotion?.id : undefined };
    }
    const totals = calcRetailOrder(
      buyable.map((l) => ({ variantId: l.variantId, quantity: l.quantity, unitPriceInclAed: l.variant.retailPriceAed.toString() })),
      { discountInclAed: coupon?.valid ? coupon.discountAed : 0, freeShipping: coupon?.valid ? coupon.freeShipping : false },
    );
    return this.shape(lines, cart, totals, coupon);
  }

  private shape(
    lines: { variantId: string; quantity: number; available: number; problem: string | null; variant: Prisma.ProductVariantGetPayload<typeof CART_VARIANT> }[],
    cart: { id: string } | null,
    totals: RetailTotals,
    coupon: { code: string; valid: boolean; reason?: string; discountAed: string; freeShipping: boolean } | null,
  ) {
    return {
      id: cart?.id ?? null,
      lines: lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        available: l.available,
        problem: l.problem,
        sku: l.variant.sku,
        sizeMl: l.variant.sizeMl,
        packType: l.variant.packType,
        unitPriceAed: l.variant.retailPriceAed.toString(),
        lineTotalAed: d(l.variant.retailPriceAed.toString()).times(l.quantity).toFixed(2),
        product: { slug: l.variant.product.slug, nameEn: l.variant.product.nameEn, nameAr: l.variant.product.nameAr, brand: l.variant.product.brand.name, image: l.variant.product.images[0] ?? null },
      })),
      itemCount: lines.reduce((s, l) => s + l.quantity, 0),
      coupon: coupon ? { code: coupon.code, valid: coupon.valid, reason: coupon.reason, discountAed: coupon.discountAed } : null,
      totals: {
        itemsAed: totals.itemsInclAed.toFixed(2),
        discountAed: totals.discountInclAed.toFixed(2),
        shippingAed: totals.shippingInclAed.toFixed(2),
        totalAed: totals.totalAed.toFixed(2),
        vatIncludedAed: totals.vatAed.toFixed(2),
      },
      canCheckout: lines.length > 0 && lines.every((l) => !l.problem),
    };
  }

  /** Add to the cart (or set the quantity with `replace`), checking the free stock first. */
  async setItem(rawKey: string | undefined, variantId: string, quantity: number, mode: "add" | "set") {
    const key = this.key(rawKey);
    const variant = await this.prisma.productVariant.findFirst({ where: { id: variantId, ...SELLABLE }, select: { id: true } });
    if (!variant) throw new NotFoundException("This item is not on sale");
    const cart = await this.prisma.cart.upsert({ where: { sessionKey: key }, update: {}, create: { sessionKey: key } });
    const existing = await this.prisma.cartItem.findUnique({ where: { cartId_variantId: { cartId: cart.id, variantId } } });
    const wanted = mode === "add" ? (existing?.quantity ?? 0) + quantity : quantity;
    if (wanted <= 0) {
      await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id, variantId } });
      return this.view(key);
    }
    const available = (await availableByVariant(this.prisma, [variantId])).get(variantId) ?? 0;
    const max = Math.min(available, RETAIL_MAX_QTY_PER_ITEM);
    if (wanted > max) {
      throw new ConflictException({ statusCode: 409, code: available === 0 ? "OUT_OF_STOCK" : wanted > RETAIL_MAX_QTY_PER_ITEM ? "MAX_QTY" : "NOT_ENOUGH", message: available === 0 ? "Sorry, this item is sold out" : `Only ${max} available`, available: max });
    }
    await this.prisma.cartItem.upsert({ where: { cartId_variantId: { cartId: cart.id, variantId } }, update: { quantity: wanted }, create: { cartId: cart.id, variantId, quantity: wanted } });
    return this.view(key);
  }

  async removeItem(rawKey: string | undefined, variantId: string) {
    const key = this.key(rawKey);
    await this.prisma.cartItem.deleteMany({ where: { variantId, cart: { sessionKey: key } } });
    return this.view(key);
  }

  async applyCoupon(rawKey: string | undefined, code: string) {
    const key = this.key(rawKey);
    const before = await this.view(key);
    if (!before.id || before.lines.length === 0) throw new BadRequestException("Your bag is empty");
    const check = await checkCoupon(this.prisma, code, before.totals.itemsAed, "RETAIL");
    if (!check.valid) throw new BadRequestException({ statusCode: 400, code: "COUPON", message: "reason" in check ? check.reason : "This code can't be used" });
    await this.prisma.cart.update({ where: { id: before.id }, data: { couponCode: code.trim().toUpperCase() } });
    return this.view(key);
  }

  async removeCoupon(rawKey: string | undefined) {
    const key = this.key(rawKey);
    await this.prisma.cart.updateMany({ where: { sessionKey: key }, data: { couponCode: null } });
    return this.view(key);
  }

  /**
   * Place the order. In one transaction: price the cart again, check the coupon, create the
   * shopper (guest or signed in), create the WEB_STORE order and reserve its stock through the
   * same SalesService as wholesale (FEFO, row locks), so the bottles can't be sold twice.
   */
  async checkout(rawKey: string | undefined, me: AuthUser | undefined, input: CheckoutInput, ip?: string) {
    const key = this.key(rawKey);
    const signedIn = me?.type === "RETAIL_CUSTOMER" ? me : undefined;
    if (input.paymentMethod === "ONLINE" && !this.payments.available) throw new BadRequestException("Card payment is not available yet. Please choose cash on delivery.");

    const result = await this.prisma.$transaction(async (tx) => {
      const cart = await this.cartFor(tx, key);
      if (!cart || cart.items.length === 0) throw new BadRequestException("Your bag is empty");
      const view = await this.view(key, tx);
      const problem = view.lines.find((l) => l.problem);
      if (problem) throw new ConflictException({ statusCode: 409, code: problem.problem, message: `${problem.product.brand} ${problem.product.nameEn} ${problem.sizeMl ?? ""}ml: ${problem.problem === "NOT_ENOUGH" ? `only ${problem.available} left` : "no longer available"}`, sku: problem.sku });

      // Coupon: checked again and counted inside the transaction
      let couponId: string | undefined;
      let campaignId: string | undefined;
      let discount = "0";
      let freeShipping = false;
      if (cart.couponCode) {
        const check = await checkCoupon(tx as unknown as PrismaService, cart.couponCode, view.totals.itemsAed, "RETAIL");
        if (!check.valid) throw new BadRequestException({ statusCode: 400, code: "COUPON", message: "reason" in check ? check.reason : "This code can't be used" });
        const coupon = await tx.coupon.findUniqueOrThrow({ where: { code: cart.couponCode }, include: { promotion: true } });
        if (coupon.maxUsesPerCustomer != null) {
          const used = await tx.salesOrder.count({ where: { couponId: coupon.id, status: { not: "CANCELLED" }, retailCustomer: { email: { equals: input.contact.email, mode: "insensitive" } } } });
          if (used >= coupon.maxUsesPerCustomer) throw new BadRequestException({ statusCode: 400, code: "COUPON", message: "You have already used this code" });
        }
        const counted = await tx.coupon.updateMany({ where: { id: coupon.id, OR: [{ maxUses: null }, { usedCount: { lt: coupon.maxUses ?? 0 } }] }, data: { usedCount: { increment: 1 } } });
        if (counted.count !== 1) throw new BadRequestException({ statusCode: 400, code: "COUPON", message: "This code has been used up" });
        couponId = coupon.id;
        campaignId = coupon.promotion.campaignId ?? undefined;
        discount = check.discountAed;
        freeShipping = "freeShipping" in check && !!check.freeShipping;
      }

      // The shopper: their account, or a guest record for this order
      const shopper = signedIn
        ? await tx.retailCustomer.findUniqueOrThrow({ where: { userId: signedIn.id } })
        : await tx.retailCustomer.create({ data: { firstName: input.contact.firstName, lastName: input.contact.lastName, email: input.contact.email, phone: input.contact.phone, marketingOptIn: input.marketingOptIn } });
      if (signedIn && !shopper.phone) await tx.retailCustomer.update({ where: { id: shopper.id }, data: { phone: input.contact.phone } });

      // A campaign named in the UTM tags gets the credit when no coupon already names one
      if (!campaignId && input.utmCampaign) {
        const c = await tx.campaign.findFirst({ where: { code: { equals: input.utmCampaign, mode: "insensitive" } }, select: { id: true } });
        campaignId = c?.id;
      }

      const totals = calcRetailOrder(
        cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity, unitPriceInclAed: i.variant.retailPriceAed.toString() })),
        { discountInclAed: discount, freeShipping },
      );
      const address = { name: `${input.contact.firstName} ${input.contact.lastName ?? ""}`.trim(), phone: input.contact.phone, ...input.address, countryCode: "AE" };
      const order = await tx.salesOrder.create({
        data: {
          number: await this.numbering.next("WEB", tx),
          channel: "WEB_STORE",
          retailCustomerId: shopper.id,
          currencyCode: "AED",
          exchangeRate: "1",
          subtotal: totals.subtotalNetAed.toString(),
          discount: totals.discountNetAed.toString(),
          shippingFee: totals.shippingNetAed.toString(),
          vatAmount: totals.vatAed.toString(),
          total: totals.totalAed.toString(),
          totalAed: totals.totalAed.toString(),
          couponId,
          isCashOnDelivery: input.paymentMethod === "COD",
          giftWrap: input.giftWrap,
          giftMessage: input.giftWrap ? input.giftMessage : undefined,
          shippingAddress: address,
          campaignId,
          utmSource: input.utmSource,
          utmMedium: input.utmMedium,
          utmCampaign: input.utmCampaign,
          createdById: signedIn?.id,
          lines: {
            create: totals.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, unitPrice: l.unitNetAed.toString(), discountPct: l.discountPct.toString(), vatRate: "5", lineTotal: l.lineNetAed.toString() })),
          },
        },
        include: { lines: true },
      });
      // Same reservation as a wholesale order: locks the stock rows and picks batches FEFO
      await this.sales.reserveAndConfirm(tx, { ...order, customer: null }, null);

      if (signedIn) {
        const hasAddress = await tx.address.count({ where: { retailCustomerId: shopper.id } });
        if (!hasAddress) await tx.address.create({ data: { type: "SHIPPING", retailCustomerId: shopper.id, line1: input.address.line1, line2: input.address.line2, area: input.address.area, city: input.address.city, emirate: input.address.emirate, phone: input.contact.phone, isDefault: true } });
      }
      // Cash on delivery: done now. Card: the bag stays until the payment goes through.
      if (input.paymentMethod === "COD") await tx.cart.delete({ where: { id: cart.id } });
      await this.audit.log({ userId: signedIn?.id, action: "CREATE", entityType: "SalesOrder", entityId: order.id, after: { number: order.number, channel: "WEB_STORE", total: order.total }, ipAddress: ip }, tx);
      return { order, cartId: cart.id, email: shopper.email };
    });

    const { order } = result;
    if (input.paymentMethod === "COD") return { orderNumber: order.number, totalAed: order.total.toString(), paymentMethod: "COD" as const, redirectUrl: null };

    // Card payment: open a session with the provider outside the database transaction
    try {
      const session = await this.payments.createSession({ orderNumber: order.number, amountAed: order.total.toFixed(2), email: result.email, description: `LUXORA order ${order.number}` });
      await this.prisma.onlinePayment.create({ data: { salesOrderId: order.id, gateway: this.payments.gateway, gatewayRef: session.gatewayRef, amount: order.total, status: "INITIATED", rawResponse: { cartId: result.cartId } } });
      return { orderNumber: order.number, totalAed: order.total.toString(), paymentMethod: "ONLINE" as const, redirectUrl: session.redirectUrl };
    } catch (e) {
      await this.cancelUnpaid(order.id, "Payment could not be started");
      this.logger.error(`Payment session for ${order.number} failed: ${e instanceof Error ? e.stack : String(e)}`);
      throw new BadGatewayException({ statusCode: 502, code: "PAYMENT_START", message: "The payment page could not be opened. Nothing was charged; please try again." });
    }
  }

  /** The provider says how a payment ended. Paid → order paid and money held as the shopper's advance; failed → order cancelled, stock released. */
  async completePayment(gatewayRef: string, payload: Record<string, unknown>) {
    const payment = await this.prisma.onlinePayment.findUnique({ where: { gatewayRef }, include: { salesOrder: true } });
    if (!payment || payment.gateway !== this.payments.gateway || !payment.salesOrder) throw new NotFoundException("Payment not found");
    const order = payment.salesOrder;
    if (payment.status !== "INITIATED") return { orderNumber: order.number, status: payment.status };
    const outcome = await this.payments.verify({ gatewayRef, payload });

    if (outcome === "FAILED") {
      await this.prisma.onlinePayment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
      await this.cancelUnpaid(order.id, "Card payment failed");
      return { orderNumber: order.number, status: "FAILED" as const };
    }

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.onlinePayment.updateMany({ where: { id: payment.id, status: "INITIATED" }, data: { status: "CAPTURED" } });
      if (claimed.count !== 1) return; // already handled by a repeat notification
      await tx.salesOrder.update({ where: { id: order.id }, data: { paymentStatus: "PAID" } });
      // The money is the shopper's advance until the order is invoiced on delivery
      await this.ledger.post(tx, {
        source: "PAYMENT_RECEIVED",
        refType: "OnlinePayment",
        refId: payment.id,
        memo: `${order.number} paid online (${payment.gateway})`,
        lines: [
          { account: ACC.BANK, debit: payment.amount.toString() },
          { account: ACC.CUSTOMER_ADVANCES, credit: payment.amount.toString() },
        ],
      });
      const cartId = (payment.rawResponse as { cartId?: string } | null)?.cartId;
      if (cartId) await tx.cart.deleteMany({ where: { id: cartId } });
    });
    return { orderNumber: order.number, status: "CAPTURED" as const };
  }

  /** Cancel a web order that was never paid and give its stock back. */
  private async cancelUnpaid(orderId: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
      if (order.status === "CANCELLED" || order.paymentStatus === "PAID") return;
      for (const line of order.lines) {
        const picks = (line.reservedPicks as unknown as BatchPick[] | null) ?? [];
        if (picks.length) await this.stock.release(tx, line.variantId, picks);
        await tx.salesOrderLine.update({ where: { id: line.id }, data: { reservedPicks: Prisma.DbNull } });
      }
      if (order.couponId) await tx.coupon.updateMany({ where: { id: order.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
      await tx.salesOrder.update({ where: { id: orderId }, data: { status: "CANCELLED", notes: reason } });
      await this.audit.log({ action: "CANCEL", entityType: "SalesOrder", entityId: orderId, after: { reason } }, tx);
    });
  }

  /** Order lookup for the confirmation page and "track my order": number + email must both match. */
  async lookup(number: string, email: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { number, channel: "WEB_STORE", retailCustomer: { email: { equals: email.trim(), mode: "insensitive" } } },
      select: { ...SHOPPER_ORDER, onlinePayments: { select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 } },
    });
    if (!order) throw new NotFoundException("Order not found");
    return order;
  }

  /** The payment a mock checkout page is about to complete (so the page can show the amount). */
  async pendingPayment(gatewayRef: string) {
    const p = await this.prisma.onlinePayment.findUnique({ where: { gatewayRef }, select: { gateway: true, status: true, amount: true, salesOrder: { select: { number: true } } } });
    if (!p || p.gateway !== this.payments.gateway) throw new NotFoundException("Payment not found");
    return { orderNumber: p.salesOrder?.number, amountAed: p.amount.toString(), status: p.status, gateway: p.gateway };
  }
}
