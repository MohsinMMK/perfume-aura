/**
 * What the perfume pages say about stock and sales. A plain module, not "use
 * server": it takes what the viewer may see, so only the authorized callers in
 * `products.ts` reach it.
 */
import {
  and,
  asc,
  businessPeriodBounds,
  commerceOrderItems,
  commerceOrders,
  db,
  desc,
  eq,
  gte,
  inArray,
  ne,
  oilLots,
  oilMovements,
  productVariants,
  shipments,
  sql,
  stockMovements,
} from "@perfume-aura/db";
import { SOLD_PERIOD_DAYS } from "./bottles";

export type PerfumeSize = { sizeMl: number; retailCents: number | null };

export type PerfumeStock = {
  sizes: Map<string, PerfumeSize[]>;
  readyBottles: Map<string, number>;
  oilLeftMl: Map<string, number>;
};

export type SoldBottles = { shop: number; website: number };

export type OilPurchase = {
  id: string;
  receivedQuantityMl: number;
  supplierName: string | null;
  boughtOn: Date | string;
};

export type PerfumeOrder = {
  orderNumber: string;
  placedAt: Date;
  quantity: number;
  status: (typeof commerceOrders.$inferSelect)["status"];
  shipmentStatus: (typeof shipments.$inferSelect)["status"] | null;
};

export type PerfumeActivity = {
  oil: { leftMl: number; heldMl: number; usedMl: number; purchases: OilPurchase[] };
  soldInPeriod: SoldBottles;
  soldEver: SoldBottles;
  /** Bottles sold per size in the period. */
  soldBySize: Record<string, number>;
  /** Null when the viewer may not open online orders. */
  recentOrders: PerfumeOrder[] | null;
};

const RECENT_ROWS = 5;

/** Oil on the shelf, held or not: the same number the Oil page shows. */
const oilLeftMl = sql<number>`coalesce(sum(${oilLots.remainingQuantityMl}), 0)::int`;

/** Sizes with prices, ready bottles and oil left for one page of perfumes. */
export async function readPerfumeStock(
  productIds: readonly string[],
  viewer: { canViewPrice: boolean },
): Promise<PerfumeStock> {
  const stock: PerfumeStock = {
    sizes: new Map(),
    readyBottles: new Map(),
    oilLeftMl: new Map(),
  };
  if (productIds.length === 0) return stock;
  const ids = [...productIds];
  const [sizes, oil] = await Promise.all([
    db
      .select({
        productId: productVariants.productId,
        sizeMl: productVariants.sizeMl,
        quantityOnHand: productVariants.quantityOnHand,
        retailCents: viewer.canViewPrice
          ? productVariants.retailCents
          : sql<number | null>`null::int`,
      })
      .from(productVariants)
      .where(and(inArray(productVariants.productId, ids), eq(productVariants.status, "active")))
      .orderBy(asc(productVariants.sizeMl), asc(productVariants.id)),
    db
      .select({ productId: oilLots.productId, leftMl: oilLeftMl })
      .from(oilLots)
      .where(inArray(oilLots.productId, ids))
      .groupBy(oilLots.productId),
  ]);
  for (const { productId, sizeMl, retailCents, quantityOnHand } of sizes) {
    stock.sizes.set(productId, [...(stock.sizes.get(productId) ?? []), { sizeMl, retailCents }]);
    stock.readyBottles.set(productId, (stock.readyBottles.get(productId) ?? 0) + quantityOnHand);
  }
  for (const row of oil) stock.oilLeftMl.set(row.productId, Number(row.leftMl));
  return stock;
}

export async function readPerfumeActivity(
  productId: string,
  viewer: { canViewOrders: boolean },
): Promise<PerfumeActivity> {
  const { from } = businessPeriodBounds(SOLD_PERIOD_DAYS);
  const [oilTotals, oilUsed, purchases, sales, recentOrders] = await Promise.all([
    db
      .select({
        leftMl: oilLeftMl,
        heldMl: sql<number>`coalesce(sum(${oilLots.reservedQuantityMl}), 0)::int`,
      })
      .from(oilLots)
      .where(eq(oilLots.productId, productId)),
    db
      .select({ usedMl: sql<number>`coalesce(-sum(${oilMovements.quantityDeltaMl}), 0)::int` })
      .from(oilMovements)
      .where(
        and(
          eq(oilMovements.productId, productId),
          eq(oilMovements.type, "sale"),
          gte(oilMovements.createdAt, from),
        ),
      ),
    db
      .select({
        id: oilLots.id,
        receivedQuantityMl: oilLots.receivedQuantityMl,
        supplierName: oilLots.supplierName,
        receivedDate: oilLots.receivedDate,
        createdAt: oilLots.createdAt,
      })
      .from(oilLots)
      .where(eq(oilLots.productId, productId))
      .orderBy(desc(oilLots.createdAt), desc(oilLots.id))
      .limit(RECENT_ROWS),
    readSales(productId, from),
    viewer.canViewOrders ? readRecentOrders(productId) : null,
  ]);
  return {
    oil: {
      leftMl: Number(oilTotals[0]?.leftMl ?? 0),
      heldMl: Number(oilTotals[0]?.heldMl ?? 0),
      usedMl: Number(oilUsed[0]?.usedMl ?? 0),
      purchases: purchases.map(({ receivedDate, createdAt, ...purchase }) => ({
        ...purchase,
        boughtOn: receivedDate ?? createdAt,
      })),
    },
    ...sales,
    recentOrders,
  };
}

/** Bottles sold, split by where: the website's sales carry their order. */
async function readSales(
  productId: string,
  from: Date,
): Promise<Pick<PerfumeActivity, "soldInPeriod" | "soldEver" | "soldBySize">> {
  const inPeriod = gte(stockMovements.createdAt, from);
  const rows = await db
    .select({
      variantId: stockMovements.variantId,
      isWebsite: sql<boolean>`coalesce(${stockMovements.refType} = 'commerce_order', false)`,
      ever: sql<number>`-sum(${stockMovements.quantityDelta})::int`,
      recent: sql<number>`coalesce(-sum(${stockMovements.quantityDelta}) filter (where ${inPeriod}), 0)::int`,
    })
    .from(stockMovements)
    .innerJoin(productVariants, eq(productVariants.id, stockMovements.variantId))
    .where(and(eq(productVariants.productId, productId), eq(stockMovements.type, "sale")))
    .groupBy(stockMovements.variantId, sql`coalesce(${stockMovements.refType} = 'commerce_order', false)`);

  const soldInPeriod: SoldBottles = { shop: 0, website: 0 };
  const soldEver: SoldBottles = { shop: 0, website: 0 };
  const soldBySize: Record<string, number> = {};
  for (const row of rows) {
    const channel = row.isWebsite ? "website" : "shop";
    soldInPeriod[channel] += Number(row.recent);
    soldEver[channel] += Number(row.ever);
    soldBySize[row.variantId] = (soldBySize[row.variantId] ?? 0) + Number(row.recent);
  }
  return { soldInPeriod, soldEver, soldBySize };
}

/** Newest orders with this perfume. A checkout nobody paid for is not an order yet. */
async function readRecentOrders(productId: string): Promise<PerfumeOrder[]> {
  return db
    .select({
      orderNumber: commerceOrders.orderNumber,
      placedAt: commerceOrders.placedAt,
      quantity: sql<number>`sum(${commerceOrderItems.quantity})::int`,
      status: commerceOrders.status,
      shipmentStatus: shipments.status,
    })
    .from(commerceOrderItems)
    .innerJoin(productVariants, eq(productVariants.id, commerceOrderItems.variantId))
    .innerJoin(commerceOrders, eq(commerceOrders.id, commerceOrderItems.orderId))
    .leftJoin(shipments, eq(shipments.orderId, commerceOrders.id))
    .where(and(eq(productVariants.productId, productId), ne(commerceOrders.status, "pending")))
    .groupBy(commerceOrders.id, shipments.id)
    .orderBy(desc(commerceOrders.placedAt), desc(commerceOrders.id))
    .limit(RECENT_ROWS);
}
