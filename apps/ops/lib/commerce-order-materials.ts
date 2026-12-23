/**
 * What one online order was made from, read back from the stock, oil and
 * packaging history its payment wrote. A plain module: callers authorize first
 * and say whether the viewer may see costs.
 */
import {
  and,
  commerceOrderItems,
  db,
  eq,
  oilMovements,
  products,
  productVariants,
  sql,
  stockMovements,
  supplyItems,
  supplyMovements,
} from "@perfume-aura/db";

export type OrderMaterials = {
  /** Oil taken for bottles made for this order. */
  oil: Array<{ productId: string; productName: string; ml: number }>;
  baseMl: number;
  /** Empty bottles and boxes. */
  packaging: Array<{ name: string; kind: "bottle" | "box"; quantity: number }>;
  bottles: Array<{
    variantId: string;
    productName: string;
    sizeMl: number;
    /** Taken from bottles already filled. */
    fromShelf: number;
    madeForOrder: number;
  }>;
  /** Bottles put back in stock after a cancel or return. */
  returnedToStock: number;
  /** Null without `stock.view-cost`, or when a bottle left without a known cost. */
  costMinor: number | null;
};

export async function readOrderMaterials(
  orderId: string,
  { canViewCost }: Readonly<{ canViewCost: boolean }>,
): Promise<OrderMaterials | null> {
  const [bottleRows, oilRows, supplyRows, [returned]] = await Promise.all([
    db.select({
      variantId: stockMovements.variantId,
      productName: products.name,
      sizeMl: productVariants.sizeMl,
      sold: sql<number>`coalesce(-sum(${stockMovements.quantityDelta}) FILTER (WHERE ${stockMovements.refType} = 'commerce_order' AND ${stockMovements.type} = 'sale'), 0)::int`,
      made: sql<number>`coalesce(sum(${stockMovements.quantityDelta}) FILTER (WHERE ${stockMovements.refType} = 'fill' AND ${stockMovements.type} = 'receive'), 0)::int`,
      costMinor: canViewCost
        ? sql<number | null>`(CASE WHEN bool_or(${stockMovements.type} = 'sale' AND ${stockMovements.unitCostCents} IS NULL) THEN NULL
            ELSE -sum(${stockMovements.quantityDelta}::bigint * ${stockMovements.unitCostCents}) FILTER (WHERE ${stockMovements.type} = 'sale') END)::float8`
        : sql<number | null>`null::float8`,
    }).from(stockMovements)
      .innerJoin(productVariants, eq(productVariants.id, stockMovements.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(sql`${stockMovements.refType} IN ('commerce_order', 'fill')`, eq(stockMovements.refId, orderId)))
      .groupBy(stockMovements.variantId, products.name, productVariants.sizeMl)
      .orderBy(products.name, productVariants.sizeMl),
    db.select({
      productId: oilMovements.productId,
      productName: products.name,
      ml: sql<number>`(-sum(${oilMovements.quantityDeltaMl}))::int`,
    }).from(oilMovements)
      .innerJoin(products, eq(products.id, oilMovements.productId))
      .where(and(eq(oilMovements.refType, "commerce_order"), eq(oilMovements.refId, orderId)))
      .groupBy(oilMovements.productId, products.name)
      .orderBy(products.name),
    db.select({
      name: supplyItems.name,
      kind: supplyItems.kind,
      quantity: sql<number>`(-sum(${supplyMovements.quantityDelta}))::int`,
    }).from(supplyMovements)
      .innerJoin(supplyItems, eq(supplyItems.id, supplyMovements.supplyId))
      .where(and(eq(supplyMovements.refType, "commerce_order"), eq(supplyMovements.refId, orderId)))
      .groupBy(supplyItems.id, supplyItems.name, supplyItems.kind)
      .orderBy(supplyItems.kind, supplyItems.name),
    db.select({ total: sql<number>`coalesce(sum(${stockMovements.quantityDelta}), 0)::int` })
      .from(commerceOrderItems)
      .innerJoin(stockMovements, and(
        eq(stockMovements.refType, "commerce_order_item"),
        eq(stockMovements.refId, sql`${commerceOrderItems.id}::text`),
      ))
      .where(eq(commerceOrderItems.orderId, orderId)),
  ]);
  if (bottleRows.length === 0 && oilRows.length === 0 && supplyRows.length === 0) return null;

  const isCostKnown = bottleRows.length > 0 && bottleRows.every((row) => row.costMinor !== null);
  return {
    oil: oilRows,
    baseMl: supplyRows.filter((row) => row.kind === "base").reduce((total, row) => total + row.quantity, 0),
    packaging: supplyRows.flatMap(({ name, kind, quantity }) => (kind === "base" ? [] : [{ name, kind, quantity }])),
    bottles: bottleRows.map((row) => ({
      variantId: row.variantId,
      productName: row.productName,
      sizeMl: row.sizeMl,
      fromShelf: row.sold - row.made,
      madeForOrder: row.made,
    })),
    returnedToStock: returned?.total ?? 0,
    costMinor: isCostKnown ? bottleRows.reduce((total, row) => total + (row.costMinor ?? 0), 0) : null,
  };
}
