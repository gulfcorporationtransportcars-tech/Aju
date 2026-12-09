import { PrismaService, Tx } from "../common/prisma/prisma.service";

/**
 * Free stock per variant (on hand − reserved) across the active warehouses that can ship
 * (stock in transit can't be sold yet). This is the same pool the wholesale team reserves
 * from, so the shop and the B2B portal never sell a bottle twice.
 */
export async function availableByVariant(db: PrismaService | Tx, variantIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(variantIds.map((id) => [id, 0]));
  if (variantIds.length === 0) return out;
  const rows = await db.stockLevel.groupBy({
    by: ["variantId"],
    where: { variantId: { in: variantIds }, warehouse: { isActive: true, type: { not: "IN_TRANSIT" } } },
    _sum: { onHand: true, reserved: true },
  });
  for (const r of rows) out.set(r.variantId, Math.max(0, (r._sum.onHand ?? 0) - (r._sum.reserved ?? 0)));
  return out;
}

/** "Only a few left" shows at this many or fewer. */
export const LOW_STOCK_AT = 3;
