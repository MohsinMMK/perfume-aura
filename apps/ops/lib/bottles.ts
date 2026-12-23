/**
 * Reads of ready-made bottles. A plain module, not "use server": it takes what
 * the viewer may see, so only the authorized callers in `stock.ts` reach it.
 */
import {
  and,
  asc,
  businessPeriodBounds,
  count,
  db,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  oilLots,
  or,
  productSeries,
  productVariants,
  products,
  sql,
  stockMovements,
  supplyItems,
} from "@perfume-aura/db";
import { likePattern } from "./commerce-search";
import { lowBottle, lowOil, lowSupply } from "./low-stock";
import { loadMovementSources, type MovementSource } from "./movement-source";
import {
  normalizePageSize,
  pageOffset,
  paginatedResult,
  parsePage,
  type PaginatedResult,
} from "./pagination";
import { sortOrder } from "./sort-order";
import type { Sort } from "./table-sort";

export type BottleFilter = "all" | "in" | "low";

export type BottleRow = {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  sizeMl: number;
  quantityOnHand: number;
  /** Part of quantityOnHand held for open website checkouts. */
  qtyReserved: number;
  reorderLevel: number;
  isLow: boolean;
  /** False when the perfume is archived: its bottles can be sold off, not counted. */
  isActive: boolean;
  soldInPeriod: number;
};

export type BottleTotals = { onHand: number; held: number; lowSizes: number };

export type LowBottleRow = {
  variantId: string;
  productId: string;
  productName: string;
  sizeMl: number;
  free: number;
  reorderLevel: number;
};

export type BottleHistoryRow = {
  id: string;
  productId: string;
  productName: string;
  sizeMl: number;
  type: (typeof stockMovements.$inferSelect)["type"];
  refType: string | null;
  quantityDelta: number;
  quantityAfter: number;
  note: string | null;
  unitCostCents: number | null;
  createdAt: Date;
  source: MovementSource | null;
};

export const SOLD_PERIOD_DAYS = 30;

/** Bottles sold per size since the start of the period, for the given sizes. */
export async function soldBySize(variantIds: readonly string[]): Promise<Map<string, number>> {
  if (variantIds.length === 0) return new Map();
  const rows = await db
    .select({
      variantId: stockMovements.variantId,
      sold: sql<number>`-sum(${stockMovements.quantityDelta})::int`,
    })
    .from(stockMovements)
    .where(
      and(
        inArray(stockMovements.variantId, [...variantIds]),
        eq(stockMovements.type, "sale"),
        gte(stockMovements.createdAt, businessPeriodBounds(SOLD_PERIOD_DAYS).from),
      ),
    )
    .groupBy(stockMovements.variantId);
  return new Map(rows.map((row) => [row.variantId, Number(row.sold)]));
}

export async function readBottles(filter: {
  q?: string;
  show?: BottleFilter;
  sort?: Sort<"bottles">;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<BottleRow>> {
  const page = parsePage(filter.page);
  const pageSize = normalizePageSize(filter.pageSize);
  const pattern = likePattern(filter.q);
  const where = and(
    eq(productVariants.status, "active"),
    // An archived perfume stays listed while bottles of it are on the shelf.
    or(eq(products.status, "active"), gt(productVariants.quantityOnHand, 0)),
    filter.show === "in" ? gt(productVariants.quantityOnHand, 0) : undefined,
    filter.show === "low" ? lowBottle : undefined,
    pattern
      ? or(ilike(products.name, pattern), ilike(productVariants.sku, pattern))
      : undefined,
  );
  const [rows, totals] = await Promise.all([
    db
      .select({
        variantId: productVariants.id,
        productId: products.id,
        productName: products.name,
        sku: productVariants.sku,
        sizeMl: productVariants.sizeMl,
        quantityOnHand: productVariants.quantityOnHand,
        qtyReserved: productVariants.qtyReserved,
        reorderLevel: productVariants.reorderLevel,
        isLow: sql<boolean>`coalesce(${lowBottle}, false)`,
        isActive: sql<boolean>`${products.status} = 'active'`,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(where)
      .orderBy(
        ...sortOrder(filter.sort, {
          name: products.name,
          size: productVariants.sizeMl,
          stock: productVariants.quantityOnHand,
          sold: sql`(
            select coalesce(-sum(${stockMovements.quantityDelta}), 0) from ${stockMovements}
            where ${stockMovements.variantId} = ${productVariants.id}
              and ${stockMovements.type} = 'sale'
              and ${stockMovements.createdAt} >= ${businessPeriodBounds(SOLD_PERIOD_DAYS).from}
          )`,
        }),
        asc(products.name),
        asc(productVariants.sizeMl),
        asc(productVariants.id),
      )
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db
      .select({ total: count(productVariants.id) })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(where),
  ]);
  const sold = await soldBySize(rows.map((row) => row.variantId));
  return paginatedResult(
    rows.map((row) => ({ ...row, soldInPeriod: sold.get(row.variantId) ?? 0 })),
    Number(totals[0]?.total ?? 0),
    page,
    pageSize,
  );
}

export async function readBottleTotals(): Promise<BottleTotals> {
  const [row] = await db
    .select({
      onHand: sql<number>`coalesce(sum(${productVariants.quantityOnHand}), 0)::int`,
      held: sql<number>`coalesce(sum(${productVariants.qtyReserved}), 0)::int`,
      lowSizes: sql<number>`(count(*) filter (where ${lowBottle}))::int`,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(productVariants.status, "active"));
  return {
    onHand: Number(row?.onHand ?? 0),
    held: Number(row?.held ?? 0),
    lowSizes: Number(row?.lowSizes ?? 0),
  };
}

export async function readLowBottles(): Promise<LowBottleRow[]> {
  return db
    .select({
      variantId: productVariants.id,
      productId: products.id,
      productName: products.name,
      sizeMl: productVariants.sizeMl,
      free: sql<number>`(${productVariants.quantityOnHand} - ${productVariants.qtyReserved})::int`,
      reorderLevel: productVariants.reorderLevel,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(lowBottle)
    .orderBy(asc(products.name), asc(productVariants.sizeMl), asc(productVariants.id));
}

export async function readBottleHistory(opts: {
  page?: number;
  pageSize?: number;
  canViewCost: boolean;
}): Promise<PaginatedResult<BottleHistoryRow>> {
  const page = parsePage(opts.page);
  const pageSize = normalizePageSize(opts.pageSize);
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: stockMovements.id,
        productId: products.id,
        productName: products.name,
        sizeMl: productVariants.sizeMl,
        type: stockMovements.type,
        refType: stockMovements.refType,
        refId: stockMovements.refId,
        quantityDelta: stockMovements.quantityDelta,
        quantityAfter: stockMovements.quantityAfter,
        note: stockMovements.note,
        unitCostCents: opts.canViewCost
          ? stockMovements.unitCostCents
          : sql<number | null>`null::int`,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(productVariants, eq(productVariants.id, stockMovements.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(stockMovements.id) }).from(stockMovements),
  ]);
  const sources = await loadMovementSources(rows);
  return paginatedResult(
    rows.map((row, index) => ({ ...row, source: sources[index] ?? null })),
    Number(totals[0]?.total ?? 0),
    page,
    pageSize,
  );
}

/**
 * How many lines "What to buy" shows: ready bottles, packaging, base and oil at
 * their reorder level. One query, because every page's menu asks for it.
 */
export async function countLowStock(): Promise<number> {
  const bottles = db
    .select({ total: sql<number>`count(*)` })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(lowBottle);
  const supplies = db
    .select({ total: sql<number>`count(*)` })
    .from(supplyItems)
    .where(lowSupply);
  const oilByPerfume = db
    .select({ id: products.id })
    .from(oilLots)
    .innerJoin(products, eq(products.id, oilLots.productId))
    .innerJoin(productSeries, eq(productSeries.id, products.seriesId))
    .where(and(eq(products.status, "active"), eq(productSeries.status, "active")))
    .groupBy(products.id, productSeries.id)
    .having(lowOil);
  const result = await db.execute<{ total: number }>(
    sql`select ((${bottles}) + (${supplies}) + (select count(*) from (${oilByPerfume}) low_oil))::int as total`,
  );
  return Number(result.rows[0]?.total ?? 0);
}
