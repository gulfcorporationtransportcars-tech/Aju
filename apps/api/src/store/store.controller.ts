import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, Ip, NotFoundException, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { UAE_EMIRATES } from "@luxora/shared";
import * as argon2 from "argon2";
import type { Request } from "express";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, Public, RequirePermissions } from "../common/auth/decorators";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { PERMISSIONS } from "@luxora/shared";
import { availableByVariant } from "./availability";
import { SHOPPER_ORDER, StoreService } from "./store.service";

const Qty = z.number().int().min(0).max(99);
const ItemBody = z.object({ variantId: z.string().min(1).max(40), quantity: Qty.min(1), mode: z.enum(["add", "set"]).default("add") });
const Phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number");

const CheckoutBody = z.object({
  contact: z.object({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().max(80).optional(), email: z.string().trim().email().toLowerCase(), phone: Phone }),
  address: z.object({ line1: z.string().trim().min(3).max(200), line2: z.string().trim().max(200).optional(), area: z.string().trim().max(100).optional(), city: z.string().trim().min(2).max(100), emirate: z.enum(UAE_EMIRATES) }),
  paymentMethod: z.enum(["COD", "ONLINE"]),
  giftWrap: z.boolean().default(false),
  giftMessage: z.string().trim().max(300).optional(),
  marketingOptIn: z.boolean().default(false),
  utmSource: z.string().max(100).optional(),
  utmMedium: z.string().max(100).optional(),
  utmCampaign: z.string().max(100).optional(),
});

const SignupBody = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80).optional(),
  email: z.string().trim().email().toLowerCase(),
  phone: Phone.optional(),
  password: z.string().min(10, "Password must be at least 10 characters").max(200),
  locale: z.enum(["EN", "AR"]).default("EN"),
  marketingOptIn: z.boolean().default(false),
});

/**
 * The shop's bag and checkout. No login needed (guests can buy); the bag is found by the key
 * the web shop keeps in an httpOnly cookie and sends as X-Cart-Key. A signed-in shopper's
 * token is used at checkout so the order goes into their account.
 */
@Public()
@Controller("store")
export class StoreController {
  constructor(private readonly store: StoreService) {}

  @Get("cart")
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  cart(@Headers("x-cart-key") key: string) {
    return this.store.view(key);
  }

  @Post("cart/items")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  addItem(@Headers("x-cart-key") key: string, @Body(zod(ItemBody)) body: z.infer<typeof ItemBody>) {
    return this.store.setItem(key, body.variantId, body.quantity, body.mode);
  }

  @Patch("cart/items/:variantId")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  setItem(@Headers("x-cart-key") key: string, @Param("variantId") variantId: string, @Body(zod(z.object({ quantity: Qty }))) body: { quantity: number }) {
    return this.store.setItem(key, variantId, body.quantity, "set");
  }

  @Delete("cart/items/:variantId")
  removeItem(@Headers("x-cart-key") key: string, @Param("variantId") variantId: string) {
    return this.store.removeItem(key, variantId);
  }

  @Post("cart/coupon")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) // stops guessing codes
  coupon(@Headers("x-cart-key") key: string, @Body(zod(z.object({ code: z.string().trim().min(2).max(40) }))) body: { code: string }) {
    return this.store.applyCoupon(key, body.code);
  }

  @Delete("cart/coupon")
  removeCoupon(@Headers("x-cart-key") key: string) {
    return this.store.removeCoupon(key);
  }

  @Post("checkout")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  checkout(@Headers("x-cart-key") key: string, @CurrentUser() me: AuthUser | undefined, @Ip() ip: string, @Body(zod(CheckoutBody)) body: z.infer<typeof CheckoutBody>) {
    return this.store.checkout(key, me, body, ip);
  }

  /** Confirmation page and "track my order": both the order number and the email must match. */
  @Get("orders/lookup")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  lookup(@Query(zod(z.object({ number: z.string().trim().min(5).max(40), email: z.string().trim().email() }))) q: { number: string; email: string }) {
    return this.store.lookup(q.number, q.email);
  }

  // ---------- Test payment gateway (PAYMENT_PROVIDER=mock) ----------
  @Get("payments/mock/:ref")
  mockPayment(@Param("ref") ref: string) {
    return this.store.pendingPayment(ref);
  }

  @Post("payments/mock/:ref/complete")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  completeMock(@Param("ref") ref: string, @Body(zod(z.object({ outcome: z.enum(["paid", "failed"]) }))) body: { outcome: "paid" | "failed" }) {
    return this.store.completePayment(ref, body);
  }
}

/** Shopper accounts: sign up here, then sign in with the normal POST /auth/login. */
@Controller("store/account")
export class StoreAccountController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async shopper(me: AuthUser) {
    if (me.type !== "RETAIL_CUSTOMER") throw new ForbiddenException("This area is for shop customers");
    const shopper = await this.prisma.retailCustomer.findUnique({ where: { userId: me.id } });
    if (!shopper) throw new ForbiddenException("This area is for shop customers");
    return shopper;
  }

  /**
   * New shop account. Earlier guest orders with the same email are NOT joined to it: that needs
   * email verification first (Step 8), or anyone could read a stranger's orders by signing up.
   */
  @Public()
  @Post("signup")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async signup(@Body(zod(SignupBody)) body: z.infer<typeof SignupBody>, @Req() req: Request) {
    const exists = await this.prisma.user.findUnique({ where: { email: body.email }, select: { id: true } });
    if (exists) throw new ConflictException({ statusCode: 409, code: "EMAIL_TAKEN", message: "An account with this email already exists. Please sign in." });
    const role = await this.prisma.role.findUniqueOrThrow({ where: { key: "RETAIL_CUSTOMER" } });
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: { type: "RETAIL_CUSTOMER", email: body.email, fullName: `${body.firstName} ${body.lastName ?? ""}`.trim(), roleId: role.id, locale: body.locale, passwordHash: await argon2.hash(body.password) },
        select: { id: true, email: true },
      });
      await tx.retailCustomer.create({ data: { userId: u.id, firstName: body.firstName, lastName: body.lastName, email: body.email, phone: body.phone, marketingOptIn: body.marketingOptIn } });
      await this.audit.log({ userId: u.id, action: "SIGN_UP", entityType: "User", entityId: u.id, ipAddress: req.ip }, tx);
      return u;
    });
    return { ok: true, email: user.email };
  }

  @Get()
  @RequirePermissions(PERMISSIONS.STORE)
  async me(@CurrentUser() me: AuthUser) {
    const s = await this.shopper(me);
    const addresses = await this.prisma.address.findMany({ where: { retailCustomerId: s.id }, orderBy: { isDefault: "desc" } });
    return { firstName: s.firstName, lastName: s.lastName, email: s.email, phone: s.phone, loyaltyPoints: s.loyaltyPoints, marketingOptIn: s.marketingOptIn, addresses };
  }

  @Get("orders")
  @RequirePermissions(PERMISSIONS.STORE)
  async orders(@CurrentUser() me: AuthUser) {
    const s = await this.shopper(me);
    return this.prisma.salesOrder.findMany({ where: { retailCustomerId: s.id }, select: SHOPPER_ORDER, orderBy: { orderDate: "desc" }, take: 100 });
  }

  @Get("orders/:number")
  @RequirePermissions(PERMISSIONS.STORE)
  async order(@CurrentUser() me: AuthUser, @Param("number") number: string) {
    const s = await this.shopper(me);
    const o = await this.prisma.salesOrder.findFirst({ where: { number, retailCustomerId: s.id }, select: SHOPPER_ORDER });
    if (!o) throw new NotFoundException("Order not found");
    return o;
  }

  @Get("wishlist")
  @RequirePermissions(PERMISSIONS.STORE)
  async wishlist(@CurrentUser() me: AuthUser) {
    const s = await this.shopper(me);
    const items = await this.prisma.wishlistItem.findMany({
      where: { retailCustomerId: s.id },
      select: { createdAt: true, variant: { select: { id: true, sizeMl: true, retailPriceAed: true, isActive: true, product: { select: { slug: true, nameEn: true, nameAr: true, isPublishedOnline: true, brand: { select: { name: true } }, images: { select: { url: true }, take: 1, orderBy: { sortOrder: "asc" } } } } } } },
      orderBy: { createdAt: "desc" },
    });
    const available = await availableByVariant(this.prisma, items.map((i) => i.variant.id));
    return items.map((i) => ({ ...i.variant, retailPriceAed: i.variant.retailPriceAed.toString(), onSale: i.variant.isActive && i.variant.product.isPublishedOnline, inStock: (available.get(i.variant.id) ?? 0) > 0 }));
  }

  @Post("wishlist")
  @RequirePermissions(PERMISSIONS.STORE)
  @HttpCode(200)
  async addWish(@CurrentUser() me: AuthUser, @Body(zod(z.object({ variantId: z.string().min(1).max(40) }))) body: { variantId: string }) {
    const s = await this.shopper(me);
    const v = await this.prisma.productVariant.findFirst({ where: { id: body.variantId, isActive: true, product: { isPublishedOnline: true, isActive: true } }, select: { id: true } });
    if (!v) throw new NotFoundException("This item is not on sale");
    await this.prisma.wishlistItem.upsert({ where: { retailCustomerId_variantId: { retailCustomerId: s.id, variantId: v.id } }, update: {}, create: { retailCustomerId: s.id, variantId: v.id } });
    return { ok: true };
  }

  @Delete("wishlist/:variantId")
  @RequirePermissions(PERMISSIONS.STORE)
  async removeWish(@CurrentUser() me: AuthUser, @Param("variantId") variantId: string) {
    const s = await this.shopper(me);
    await this.prisma.wishlistItem.deleteMany({ where: { retailCustomerId: s.id, variantId } });
    return { ok: true };
  }
}
