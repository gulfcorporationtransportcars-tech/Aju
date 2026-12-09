import { Body, Controller, Delete, Get, Header, HttpCode, Module, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { Prisma } from "@luxora/db";
import { d, PERMISSIONS } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { customerExposureAed, customerStatement, invoiceBalance } from "../sales/crm.controller";
import { SalesModule } from "../sales/sales.module";
import { B2bPortalService, MAX_ORDER_LINES } from "./b2b-portal.service";

const CatalogueQuery = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  brandId: z.string().max(40).optional(),
  inStock: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
const CodeLines = z.object({ lines: z.array(z.object({ code: z.string().trim().min(1).max(60), quantity: z.number().int().min(1).max(100_000) })).min(1).max(MAX_ORDER_LINES) });
const CartLines = z.object({ lines: z.array(z.object({ variantId: z.string().min(1).max(40), quantity: z.number().int().min(1).max(100_000) })).min(1).max(MAX_ORDER_LINES) });
const OrderBody = z.object({ notes: z.string().trim().max(1000).optional(), poNumber: z.string().trim().max(60).optional(), requiredBy: z.coerce.date().optional() });

/** Order lines as the customer sees them: no costs or batch reservations. */
const LINE = { select: { id: true, quantity: true, deliveredQty: true, unitPrice: true, discountPct: true, vatRate: true, lineTotal: true, variant: { select: { id: true, sku: true, barcode: true, sizeMl: true, packType: true, product: { select: { nameEn: true, nameAr: true, brand: { select: { name: true } } } } } } } } as const;
const ORDER = {
  id: true,
  number: true,
  channel: true,
  status: true,
  orderDate: true,
  requiredBy: true,
  subtotal: true,
  discount: true,
  shippingFee: true,
  vatAmount: true,
  total: true,
  notes: true,
  invoices: { where: { status: { not: "VOID" } }, select: { id: true, number: true, status: true } },
} satisfies Prisma.SalesOrderSelect;

/**
 * The wholesale ordering portal. Every query is filtered by the signed-in user's own
 * customerId: another customer's order or invoice is "not found", even with its id.
 */
@Controller("portal/b2b")
@RequirePermissions(PERMISSIONS.PORTAL_B2B)
export class B2bPortalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly portal: B2bPortalService,
  ) {}

  @Get("me")
  async me(@CurrentUser() me: AuthUser) {
    const c = await this.portal.customerOf(me);
    const { outstanding, exposure } = await customerExposureAed(this.prisma, c.id);
    const overdue = await this.prisma.invoice.count({ where: { customerId: c.id, status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] }, dueDate: { lt: new Date() } } });
    return {
      code: c.code,
      companyName: c.companyName,
      status: c.status,
      trn: c.trn,
      countryCode: c.countryCode,
      emirate: c.emirate,
      priceTier: c.priceTier,
      hasOwnPriceList: !!c.priceListId,
      paymentTermsDays: c.paymentTermsDays,
      creditLimitAed: c.creditLimitAed.toString(),
      availableCreditAed: c.paymentTermsDays > 0 ? d(c.creditLimitAed.toString()).minus(exposure).toFixed(2) : null,
      outstandingAed: outstanding.toFixed(2),
      overdueInvoices: overdue,
      vatRate: c.countryCode === "AE" ? 5 : 0,
    };
  }

  @Get("brands")
  async brands(@CurrentUser() me: AuthUser) {
    await this.portal.customerOf(me);
    return this.prisma.brand.findMany({ where: { isActive: true, products: { some: { isActive: true, isPublishedB2b: true } } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  }

  @Get("catalogue")
  async catalogue(@CurrentUser() me: AuthUser, @Query(zod(CatalogueQuery)) q: z.infer<typeof CatalogueQuery>) {
    return this.portal.catalogue(await this.portal.customerOf(me), q);
  }

  /** Check quick-order lines (SKU or barcode + quantity) before adding them. */
  @Post("quick-order/check")
  @HttpCode(200)
  async check(@CurrentUser() me: AuthUser, @Body(zod(CodeLines)) body: z.infer<typeof CodeLines>) {
    return this.portal.resolve(await this.portal.customerOf(me), body.lines);
  }

  /** Read a CSV (sku,quantity) and check every line. */
  @Post("quick-order/csv")
  @HttpCode(200)
  async csv(@CurrentUser() me: AuthUser, @Body(zod(z.object({ csv: z.string().min(1).max(200_000) }))) body: { csv: string }) {
    const customer = await this.portal.customerOf(me);
    return this.portal.resolve(customer, this.portal.parseOrderCsv(body.csv));
  }

  @Get("cart")
  async cart(@CurrentUser() me: AuthUser) {
    return this.portal.cart(me, await this.portal.customerOf(me));
  }

  @Post("cart/lines")
  @HttpCode(200)
  async addLines(@CurrentUser() me: AuthUser, @Body(zod(CartLines)) body: z.infer<typeof CartLines>) {
    return this.portal.addToCart(me, await this.portal.customerOf(me), body.lines, "add");
  }

  @Patch("cart/lines/:variantId")
  async setLine(@CurrentUser() me: AuthUser, @Param("variantId") variantId: string, @Body(zod(z.object({ quantity: z.number().int().min(0).max(100_000) }))) body: { quantity: number }) {
    return this.portal.addToCart(me, await this.portal.customerOf(me), [{ variantId, quantity: body.quantity }], "set");
  }

  @Delete("cart/lines/:variantId")
  async removeLine(@CurrentUser() me: AuthUser, @Param("variantId") variantId: string) {
    const customer = await this.portal.customerOf(me);
    await this.prisma.cartItem.deleteMany({ where: { variantId, cart: { sessionKey: `b2b:${me.id}` } } });
    return this.portal.cart(me, customer);
  }

  @Delete("cart")
  async clear(@CurrentUser() me: AuthUser) {
    const customer = await this.portal.customerOf(me);
    await this.portal.clearCart(me);
    return this.portal.cart(me, customer);
  }

  /** Place the order (credit limit and stock are checked; a 409 says which). */
  @Post("orders")
  async place(@CurrentUser() me: AuthUser, @Body(zod(OrderBody)) body: z.infer<typeof OrderBody>) {
    return this.portal.placeOrder(me, await this.portal.customerOf(me), body);
  }

  @Get("orders")
  async orders(@CurrentUser() me: AuthUser, @Query(zod(z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) }))) q: { page: number; pageSize: number }) {
    const c = await this.portal.customerOf(me);
    const where = { customerId: c.id };
    const [items, total] = await Promise.all([
      this.prisma.salesOrder.findMany({ where, select: { ...ORDER, _count: { select: { lines: true } } }, orderBy: { orderDate: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.salesOrder.count({ where }),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  @Get("orders/:id")
  async order(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    const c = await this.portal.customerOf(me);
    const o = await this.prisma.salesOrder.findFirst({ where: { id, customerId: c.id }, select: { ...ORDER, shippingAddress: true, lines: LINE, deliveryNotes: { select: { number: true, deliveredOn: true } } } });
    if (!o) throw new NotFoundException("Order not found");
    return o;
  }

  @Post("orders/:id/reorder")
  @HttpCode(200)
  async reorder(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.portal.reorder(me, await this.portal.customerOf(me), id);
  }

  @Get("invoices")
  async invoices(@CurrentUser() me: AuthUser) {
    const c = await this.portal.customerOf(me);
    const now = new Date();
    const list = await this.prisma.invoice.findMany({ where: { customerId: c.id, status: { not: "DRAFT" } }, select: { id: true, number: true, type: true, status: true, issueDate: true, dueDate: true, total: true, totalAed: true, amountPaid: true, amountCredited: true, salesOrder: { select: { id: true, number: true } } }, orderBy: { issueDate: "desc" }, take: 200 });
    return list.map((i) => {
      const balance = invoiceBalance(i);
      return { ...i, balance: balance.toFixed(2), isOverdue: i.status !== "VOID" && balance.greaterThan(0) && !!i.dueDate && i.dueDate < now };
    });
  }

  @Get("invoices/:id")
  async invoice(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    const c = await this.portal.customerOf(me);
    const inv = await this.prisma.invoice.findFirst({
      where: { id, customerId: c.id, status: { not: "DRAFT" } },
      select: {
        id: true, number: true, type: true, status: true, issueDate: true, supplyDate: true, dueDate: true, currencyCode: true, subtotal: true, discount: true, vatAmount: true, total: true, vatAmountAed: true, totalAed: true,
        amountPaid: true, amountCredited: true, customerTrn: true, billToSnapshot: true, signatoryName: true, signatoryTitle: true,
        lines: { select: { description: true, quantity: true, unitPrice: true, discountPct: true, vatRate: true, vatAmount: true, lineTotal: true } },
        salesOrder: { select: { id: true, number: true } },
      },
    });
    if (!inv) throw new NotFoundException("Invoice not found");
    const company = await this.prisma.setting.findUnique({ where: { key: "company.profile" } });
    return { ...inv, balance: invoiceBalance(inv).toFixed(2), title: inv.type === "EXPORT_INVOICE" ? { en: "Tax Invoice (Export, zero-rated)", ar: "فاتورة ضريبية (تصدير - نسبة صفر)" } : { en: "Tax Invoice", ar: "فاتورة ضريبية" }, seller: company?.value };
  }

  @Get("statement")
  async statement(@CurrentUser() me: AuthUser, @Query(zod(z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }))) q: { from?: Date; to?: Date }) {
    const c = await this.portal.customerOf(me);
    return customerStatement(this.prisma, c.id, q);
  }

  /** Price list for this customer, as a CSV that opens in Excel. */
  @Get("price-list.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="luxora-price-list.csv"')
  @Header("Cache-Control", "no-store")
  async priceList(@CurrentUser() me: AuthUser) {
    return this.portal.priceListCsv(await this.portal.customerOf(me));
  }
}

@Module({ imports: [SalesModule], providers: [B2bPortalService], controllers: [B2bPortalController] })
export class B2bPortalModule {}
