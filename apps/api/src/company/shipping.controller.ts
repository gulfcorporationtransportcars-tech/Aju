import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { Prisma, ShipmentStatus } from "@luxora/db";
import { d, daysUntil, PERMISSIONS, sum } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { Money, PageQuery, skipTake, toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { NumberingService } from "../core/numbering/numbering.service";
import { COMPANY_PROFILE } from "@luxora/db";

const STATUSES = Object.values(ShipmentStatus) as [ShipmentStatus, ...ShipmentStatus[]];

const ShipmentBody = z.object({
  salesOrderId: z.string().optional(),
  customerId: z.string().optional(),
  mode: z.enum(["OWN_DRIVER", "COURIER", "AIR_FREIGHT", "SEA_FREIGHT", "ROAD_FREIGHT"]),
  carrier: z.string().optional(),
  trackingNo: z.string().optional(),
  destinationCountryCode: z.string().length(2).toUpperCase().optional(),
  incoterm: z.enum(["EXW", "FCA", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"]).optional(),
  packages: z.number().int().min(1).default(1),
  grossWeightKg: Money.optional(),
  shippingCostAed: Money.optional(),
});
const EventBody = z.object({ status: z.enum(STATUSES), location: z.string().optional(), note: z.string().optional(), occurredAt: z.coerce.date().optional() });

/** Allowed next steps for a shipment. */
const NEXT: Record<ShipmentStatus, ShipmentStatus[]> = {
  PENDING: ["PICKED_UP", "IN_TRANSIT", "FAILED"],
  PICKED_UP: ["IN_TRANSIT", "CUSTOMS", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"],
  IN_TRANSIT: ["IN_TRANSIT", "CUSTOMS", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"],
  CUSTOMS: ["CUSTOMS", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "FAILED"],
  DELIVERED: [],
  FAILED: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "RETURNED"],
  RETURNED: [],
};

/** HS code for perfumes and toilet waters (GCC tariff 3303.00). */
const HS_PERFUME = "3303.00.10";

/** The FTA expects proof that zero-rated exports left the UAE within 90 days. */
const EXPORT_EVIDENCE_DAYS = 90;

@Controller("shipping")
export class ShippingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly audit: AuditService,
  ) {}

  @Get("shipments")
  @RequirePermissions(PERMISSIONS.SALES_READ)
  async list(@Query(zod(PageQuery.extend({ status: z.enum(STATUSES).optional(), customerId: z.string().optional() }))) q: PageQuery & { status?: ShipmentStatus; customerId?: string }) {
    const where: Prisma.ShipmentWhereInput = { status: q.status, customerId: q.customerId, ...(q.q ? { OR: [{ number: { contains: q.q, mode: "insensitive" } }, { trackingNo: { contains: q.q, mode: "insensitive" } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.shipment.findMany({ where, include: { customer: { select: { companyName: true } }, salesOrder: { select: { number: true } } }, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
      this.prisma.shipment.count({ where }),
    ]);
    return toPage(items, total, q);
  }

  @Get("shipments/:id")
  @RequirePermissions(PERMISSIONS.SALES_READ)
  async get(@Param("id") id: string) {
    const s = await this.prisma.shipment.findUnique({ where: { id }, include: { events: { orderBy: { occurredAt: "asc" } }, documents: true, customer: true, salesOrder: { select: { id: true, number: true } } } });
    if (!s) throw new NotFoundException();
    return s;
  }

  @Post("shipments")
  @RequirePermissions(PERMISSIONS.SHIPPING_MANAGE)
  async create(@CurrentUser() me: AuthUser, @Body(zod(ShipmentBody)) body: z.infer<typeof ShipmentBody>) {
    let customerId = body.customerId;
    let country = body.destinationCountryCode;
    if (body.salesOrderId) {
      const order = await this.prisma.salesOrder.findUniqueOrThrow({ where: { id: body.salesOrderId }, include: { customer: true } });
      if (!["CONFIRMED", "PARTIALLY_DELIVERED", "DELIVERED", "INVOICED"].includes(order.status)) throw new ConflictException(`Order ${order.number} is ${order.status}`);
      if (customerId && order.customerId !== customerId) throw new BadRequestException("That order belongs to another customer");
      customerId = order.customerId ?? undefined;
      country = country ?? order.customer?.countryCode;
    }
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.shipment.create({ data: { ...body, customerId, destinationCountryCode: country ?? "AE", number: await this.numbering.next("SHP", tx), events: { create: { status: "PENDING", note: "Shipment created" } } } });
      await this.audit.log({ userId: me.id, action: "CREATE", entityType: "Shipment", entityId: s.id, after: s }, tx);
      return s;
    });
  }

  @Patch("shipments/:id")
  @RequirePermissions(PERMISSIONS.SHIPPING_MANAGE)
  update(@Param("id") id: string, @Body(zod(ShipmentBody.pick({ carrier: true, trackingNo: true, incoterm: true, packages: true, grossWeightKg: true, shippingCostAed: true }).partial())) body: Partial<z.infer<typeof ShipmentBody>>) {
    return this.prisma.shipment.update({ where: { id }, data: body });
  }

  /** Tracking update (from the courier's webhook, or a driver on the phone). */
  @Post("shipments/:id/events")
  @RequirePermissions(PERMISSIONS.SHIPPING_MANAGE)
  async addEvent(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(EventBody)) body: z.infer<typeof EventBody>) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.shipment.findUniqueOrThrow({ where: { id } });
      if (!NEXT[s.status].includes(body.status)) throw new ConflictException(`A ${s.status} shipment can't move to ${body.status}`);
      const at = body.occurredAt ?? new Date();
      await tx.shipmentEvent.create({ data: { shipmentId: id, status: body.status, location: body.location, note: body.note, occurredAt: at } });
      const after = await tx.shipment.update({
        where: { id },
        data: {
          status: body.status,
          ...(!s.shippedAt && ["PICKED_UP", "IN_TRANSIT"].includes(body.status) ? { shippedAt: at } : {}),
          ...(body.status === "DELIVERED" ? { deliveredAt: at } : {}),
        },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      await this.audit.log({ userId: me.id, action: body.status, entityType: "Shipment", entityId: id, before: { status: s.status }, after: { status: body.status } }, tx);
      return after;
    });
  }

  /**
   * Export pack: the data for the commercial invoice, packing list and certificate of
   * origin request, taken from the order's invoice and the batches shipped.
   */
  @Get("shipments/:id/export-pack")
  @RequirePermissions(PERMISSIONS.SALES_READ)
  async exportPack(@Param("id") id: string) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id }, include: { customer: true, documents: true } });
    if (s.destinationCountryCode === "AE") throw new BadRequestException("This is a UAE delivery, not an export");
    if (!s.salesOrderId) throw new BadRequestException("Link the shipment to a sales order first");
    const order = await this.prisma.salesOrder.findUniqueOrThrow({
      where: { id: s.salesOrderId },
      include: {
        invoices: { where: { status: { not: "VOID" } }, include: { lines: true } },
        deliveryNotes: { include: { lines: { include: { batch: { include: { originCountry: true } }, variant: { include: { product: { include: { brand: { include: { originCountry: true } } } } } } } } } },
      },
    });
    const invoice = order.invoices[0];
    const picked = order.deliveryNotes.flatMap((dn) => dn.lines);
    return {
      shipment: { number: s.number, mode: s.mode, carrier: s.carrier, trackingNo: s.trackingNo, incoterm: s.incoterm, packages: s.packages, grossWeightKg: s.grossWeightKg },
      exporter: { name: COMPANY_PROFILE.legalName, address: COMPANY_PROFILE.businessAddress, licenceNo: COMPANY_PROFILE.licenceNumber, phone: COMPANY_PROFILE.phone, trn: COMPANY_PROFILE.trn },
      consignee: s.customer ? { name: s.customer.companyName, address: s.customer.address, city: s.customer.city, country: s.customer.countryCode, phone: s.customer.phone } : null,
      commercialInvoice: invoice ? { number: invoice.number, date: invoice.issueDate, currency: invoice.currencyCode, total: invoice.total, lines: invoice.lines.map((l) => ({ description: l.description, hsCode: HS_PERFUME, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal })) } : null,
      packingList: picked.map((l) => ({
        sku: l.variant.sku,
        description: `${l.variant.product.brand.name} ${l.variant.product.nameEn}${l.variant.sizeMl ? ` ${l.variant.sizeMl}ml` : ""}`,
        batchNo: l.batch?.batchNo,
        expiresOn: l.batch?.expiresOn,
        quantity: l.quantity,
        countryOfOrigin: l.batch?.originCountry?.nameEn ?? l.variant.product.brand.originCountry?.nameEn ?? null,
        hsCode: HS_PERFUME,
      })),
      totalUnits: picked.reduce((a, l) => a + l.quantity, 0),
      notes: ["Perfumes contain alcohol and are classed as dangerous goods (UN 1266, class 3) for air freight: the carrier needs an MSDS and DG declaration.", "Request the certificate of origin from the issuing chamber using the packing list origins."],
      attachedDocuments: s.documents.map((doc) => ({ type: doc.type, title: doc.title })),
    };
  }

  /**
   * Zero-rated export invoices still missing proof of export (airway bill or bill of
   * lading on a delivered shipment). Without it, 5% VAT may be due on the sale.
   */
  @Get("export-evidence")
  @RequirePermissions(PERMISSIONS.SALES_READ)
  async exportEvidence() {
    const invoices = await this.prisma.invoice.findMany({
      where: { type: "EXPORT_INVOICE", status: { not: "VOID" } },
      include: { customer: { select: { companyName: true, countryCode: true } }, salesOrder: { include: { shipments: { include: { documents: { where: { type: { in: ["AIRWAY_BILL", "BILL_OF_LADING"] } } } } } } } },
      orderBy: { issueDate: "asc" },
    });
    const rows = invoices.map((inv) => {
      const shipments = inv.salesOrder?.shipments ?? [];
      const evidence = shipments.some((sh) => sh.documents.length > 0 && ["IN_TRANSIT", "CUSTOMS", "OUT_FOR_DELIVERY", "DELIVERED"].includes(sh.status));
      const deadline = new Date(inv.issueDate.getTime() + EXPORT_EVIDENCE_DAYS * 86_400_000);
      return { invoiceId: inv.id, number: inv.number, customer: inv.customer?.companyName, country: inv.customer?.countryCode, totalAed: inv.totalAed, issueDate: inv.issueDate, evidenceOnFile: evidence, deadline, daysLeft: daysUntil(deadline) };
    });
    const missing = rows.filter((r) => !r.evidenceOnFile);
    return { missing, atRiskVatAed: sum(missing.map((r) => d(r.totalAed.toString()).times(5).dividedBy(100))).toFixed(2), withEvidence: rows.length - missing.length };
  }
}
