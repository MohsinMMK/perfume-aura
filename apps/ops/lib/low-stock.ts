/**
 * One rule for "low", shared by the menu badge, "What to buy" and every status:
 * what is free (on hand minus held for website checkouts) has reached its
 * reorder level.
 */
import {
  and,
  eq,
  gt,
  oilLots,
  or,
  productSeries,
  productVariants,
  products,
  sql,
  supplyItems,
} from "@perfume-aura/db";

/**
 * Series perfumes are made at sale, so an empty shelf is normal for them; they
 * count as low only when a reorder level was set. Their oil and packaging are
 * counted on their own.
 */
const tracksFinishedStock = or(
  sql`${products.seriesId} is null`,
  gt(productVariants.reorderLevel, 0),
);

/** Needs `product_variants` joined to `products`. */
export const lowBottle = and(
  eq(productVariants.status, "active"),
  eq(products.status, "active"),
  sql`${productVariants.quantityOnHand} - ${productVariants.qtyReserved} <= ${productVariants.reorderLevel}`,
  tracksFinishedStock,
);

export const lowSupply = and(
  eq(supplyItems.status, "active"),
  sql`${supplyItems.quantityOnHand} - ${supplyItems.reservedQuantity} <= ${supplyItems.reorderLevel}`,
);

export const freeOilMl = sql<number>`coalesce(sum(${oilLots.remainingQuantityMl} - ${oilLots.reservedQuantityMl}), 0)::int`;

/**
 * For HAVING, grouped by perfume and series over an inner join on `oil_lots`:
 * oil counts as low only once some was bought, so a new catalog does not raise
 * an alert for every perfume.
 */
export const lowOil = sql`${freeOilMl} <= ${productSeries.oilReorderLevelMl}`;
