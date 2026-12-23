/**
 * Oil reads for Ops. A plain module, not "use server": its functions take the
 * viewer's cost visibility, so only an authorized caller in `oil.ts` may reach
 * them.
 */
import {
  and,
  asc,
  bottlesFromOil,
  businessPeriodBounds,
  count,
  db,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  oilDaysLeft,
  oilLots,
  oilMovements,
  or,
  productSeries,
  productVariants,
  products,
  sql,
} from "@perfume-aura/db";
import { likePattern } from "./commerce-search";
import { freeOilMl, lowOil } from "./low-stock";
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

/** "Used lately" everywhere on the oil page: today and the 29 days before. */
const USAGE_DAYS = 30;

export type OilFilter = "with" | "low" | "none" | "all";

export type OilOverview = {
  leftMl: number;
  heldMl: number;
  freeMl: number;
  usedLast30DaysMl: number;
  receivedMl: number;
  /** Net change from hand corrections; negative when oil was lost. */
  correctedMl: number;
  perfumesWithOil: number;
  perfumesLow: number;
  perfumesNeverBought: number;
};

export type OilPerfumeRow = {
  productId: string;
  productName: string;
  seriesName: string | null;
  leftMl: number;
  heldMl: number;
  /** What the purchases still in use held when they came in. */
  openedMl: number;
  /** Left at or below this is low; null when the perfume has no series. */
  lowAtMl: number | null;
  usedLast30DaysMl: number;
  usedMl: number;
  daysLeft: number | null;
  /** Bottles the free oil fills, each size on its own; oil only. */
  canMake: { sizeMl: number; bottles: number }[];
  status: "ok" | "low" | "out" | "none" | "archived";
};

export type OilPurchaseRow = {
  id: string;
  productName: string;
  receivedMl: number;
  leftMl: number;
  supplierName: string | null;
  supplierReference: string | null;
  totalCostCents: number | null;
  receivedDate: string | null;
  note: string | null;
  createdAt: Date;
};

export type OilHistoryRow = {
  id: string;
  productName: string;
  type: "receive" | "sale" | "adjust";
  deltaMl: number;
  /** All of the perfume's oil after this change, not only this purchase's. */
  leftAfterMl: number;
  note: string | null;
  createdAt: Date;
  /** Used to fill bottles before anyone bought them. */
  isFillAhead: boolean;
  source: MovementSource | null;
};

export type OilPerfumeOption = {
  id: string;
  name: string;
  seriesName: string | null;
  isArchived: boolean;
  hasPurchases: boolean;
  leftMl: number;
  heldMl: number;
};

type PageOptions = { page?: number; pageSize?: number };

/** One row per perfume, bought or not; every list and total reads from it. */
function oilByPerfume() {
  const hasPurchases = sql<boolean>`count(${oilLots.id}) > 0`;
  const isSold = sql`${products.status} = 'active' and ${productSeries.status} = 'active'`;
  return db
    .select({
      productId: products.id,
      productName: products.name,
      seriesName: sql<string | null>`${productSeries.name}`.as("series_name"),
      isArchived: sql<boolean>`${products.status} <> 'active'`.as("is_archived"),
      concentrationPercent: productSeries.oilConcentrationPercent,
      reorderLevelMl: productSeries.oilReorderLevelMl,
      leftMl: sql<number>`coalesce(sum(${oilLots.remainingQuantityMl}), 0)::int`.as("left_ml"),
      heldMl: sql<number>`coalesce(sum(${oilLots.reservedQuantityMl}), 0)::int`.as("held_ml"),
      freeMl: freeOilMl.as("free_ml"),
      openedMl: sql<number>`coalesce(sum(${oilLots.receivedQuantityMl}) filter (where ${oilLots.remainingQuantityMl} > 0), 0)::int`.as("opened_ml"),
      hasPurchases: hasPurchases.as("has_purchases"),
      isLow: sql<boolean>`coalesce(${hasPurchases} and ${isSold} and ${lowOil}, false)`.as("is_low"),
      isNeverBought: sql<boolean>`coalesce(not (${hasPurchases}) and ${isSold}, false)`.as("is_never_bought"),
    })
    .from(products)
    .leftJoin(productSeries, eq(productSeries.id, products.seriesId))
    .leftJoin(oilLots, eq(oilLots.productId, products.id))
    .groupBy(products.id, productSeries.id)
    .as("oil_shelf");
}

export async function readOilOverview(): Promise<OilOverview> {
  const shelf = oilByPerfume();
  const { from } = businessPeriodBounds(USAGE_DAYS);
  const [[stock], [moved]] = await Promise.all([
    db
      .select({
        leftMl: sql<number>`coalesce(sum(${shelf.leftMl}), 0)::int`,
        heldMl: sql<number>`coalesce(sum(${shelf.heldMl}), 0)::int`,
        freeMl: sql<number>`coalesce(sum(${shelf.freeMl}), 0)::int`,
        perfumesWithOil: sql<number>`(count(*) filter (where ${shelf.leftMl} > 0))::int`,
        perfumesLow: sql<number>`(count(*) filter (where ${shelf.isLow}))::int`,
        perfumesNeverBought: sql<number>`(count(*) filter (where ${shelf.isNeverBought}))::int`,
      })
      .from(shelf),
    db
      .select({
        usedLast30DaysMl: sql<number>`coalesce(-sum(${oilMovements.quantityDeltaMl}) filter (where ${oilMovements.type} = 'sale' and ${oilMovements.createdAt} >= ${from}), 0)::int`,
        receivedMl: sql<number>`coalesce(sum(${oilMovements.quantityDeltaMl}) filter (where ${oilMovements.type} = 'receive'), 0)::int`,
        correctedMl: sql<number>`coalesce(sum(${oilMovements.quantityDeltaMl}) filter (where ${oilMovements.type} = 'adjust'), 0)::int`,
      })
      .from(oilMovements),
  ]);
  return { ...stock!, ...moved! };
}

export async function readOilPerfumes(
  options: PageOptions & { filter: OilFilter; q?: string; sort?: Sort<"oil"> },
): Promise<PaginatedResult<OilPerfumeRow>> {
  const page = parsePage(options.page);
  const pageSize = normalizePageSize(options.pageSize);
  const shelf = oilByPerfume();
  const byFilter = {
    with: gt(shelf.leftMl, 0),
    low: sql`${shelf.isLow}`,
    none: sql`${shelf.isNeverBought}`,
    // An archived perfume stays listed while its oil is still on the shelf.
    all: or(sql`not ${shelf.isArchived}`, gt(shelf.leftMl, 0)),
  }[options.filter];
  const pattern = likePattern(options.q);
  const where = and(
    byFilter,
    pattern
      ? or(ilike(shelf.productName, pattern), ilike(shelf.seriesName, pattern))
      : undefined,
  );

  const [rows, totals] = await Promise.all([
    db
      .select()
      .from(shelf)
      .where(where)
      .orderBy(
        ...sortOrder(options.sort, {
          name: shelf.productName,
          left: shelf.leftMl,
          used: sql`(
            select coalesce(-sum(${oilMovements.quantityDeltaMl}), 0) from ${oilMovements}
            where ${oilMovements.productId} = ${shelf.productId}
              and ${oilMovements.type} = 'sale'
              and ${oilMovements.createdAt} >= ${businessPeriodBounds(USAGE_DAYS).from}
          )`,
        }),
        ...(options.filter === "low" ? [asc(shelf.freeMl)] : []),
        asc(shelf.productName),
        asc(shelf.productId),
      )
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count() }).from(shelf).where(where),
  ]);
  const productIds = rows.map((row) => row.productId);
  const [usage, sizes] = await Promise.all([
    readUsage(productIds),
    readSizes(productIds),
  ]);

  const items = rows.map((row): OilPerfumeRow => {
    const used = usage.get(row.productId);
    const usedLast30DaysMl = used?.usedLast30DaysMl ?? 0;
    const percent = row.concentrationPercent;
    return {
      productId: row.productId,
      productName: row.productName,
      seriesName: row.seriesName,
      leftMl: row.leftMl,
      heldMl: row.heldMl,
      openedMl: row.openedMl,
      lowAtMl:
        row.reorderLevelMl === null ? null : row.reorderLevelMl + row.heldMl,
      usedLast30DaysMl,
      usedMl: used?.usedMl ?? 0,
      daysLeft: oilDaysLeft(row.freeMl, usedLast30DaysMl, USAGE_DAYS),
      canMake:
        percent === null || row.freeMl <= 0
          ? []
          : (sizes.get(row.productId) ?? []).map((sizeMl) => ({
              sizeMl,
              bottles: bottlesFromOil(row.freeMl, sizeMl, percent),
            })),
      status: perfumeStatus(row),
    };
  });
  return paginatedResult(items, Number(totals[0]?.total ?? 0), page, pageSize);
}

function perfumeStatus(row: {
  isArchived: boolean;
  hasPurchases: boolean;
  leftMl: number;
  isLow: boolean;
}): OilPerfumeRow["status"] {
  if (row.isArchived) return "archived";
  if (!row.hasPurchases) return "none";
  if (row.leftMl === 0) return "out";
  return row.isLow ? "low" : "ok";
}

/** Oil that filled bottles, for a sale or ahead of one; corrections are not use. */
async function readUsage(productIds: string[]) {
  if (productIds.length === 0) return new Map<string, never>();
  const { from } = businessPeriodBounds(USAGE_DAYS);
  const rows = await db
    .select({
      productId: oilMovements.productId,
      usedMl: sql<number>`(-sum(${oilMovements.quantityDeltaMl}))::int`,
      usedLast30DaysMl: sql<number>`coalesce(-sum(${oilMovements.quantityDeltaMl}) filter (where ${oilMovements.createdAt} >= ${from}), 0)::int`,
    })
    .from(oilMovements)
    .where(
      and(inArray(oilMovements.productId, productIds), eq(oilMovements.type, "sale")),
    )
    .groupBy(oilMovements.productId);
  return new Map(rows.map((row) => [row.productId, row]));
}

async function readSizes(productIds: string[]): Promise<Map<string, number[]>> {
  if (productIds.length === 0) return new Map();
  const rows = await db
    .selectDistinct({
      productId: productVariants.productId,
      sizeMl: productVariants.sizeMl,
    })
    .from(productVariants)
    .where(
      and(
        inArray(productVariants.productId, productIds),
        eq(productVariants.status, "active"),
      ),
    )
    .orderBy(asc(productVariants.productId), asc(productVariants.sizeMl));
  const byProduct = new Map<string, number[]>();
  for (const row of rows) {
    byProduct.set(row.productId, [...(byProduct.get(row.productId) ?? []), row.sizeMl]);
  }
  return byProduct;
}

/** Perfumes for the Add and Correct pickers. */
export async function readOilPerfumeOptions(): Promise<OilPerfumeOption[]> {
  const shelf = oilByPerfume();
  return db
    .select({
      id: shelf.productId,
      name: shelf.productName,
      seriesName: shelf.seriesName,
      isArchived: shelf.isArchived,
      hasPurchases: shelf.hasPurchases,
      leftMl: shelf.leftMl,
      heldMl: shelf.heldMl,
    })
    .from(shelf)
    .where(or(sql`not ${shelf.isArchived}`, gt(shelf.leftMl, 0)))
    .orderBy(asc(shelf.seriesName), asc(shelf.productName), asc(shelf.productId));
}

export async function readOilPurchases(
  options: PageOptions & { canViewCost: boolean },
): Promise<PaginatedResult<OilPurchaseRow>> {
  const { canViewCost } = options;
  const page = parsePage(options.page);
  const pageSize = normalizePageSize(options.pageSize);
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: oilLots.id,
        productName: products.name,
        receivedMl: oilLots.receivedQuantityMl,
        leftMl: oilLots.remainingQuantityMl,
        supplierName: oilLots.supplierName,
        supplierReference: oilLots.supplierReference,
        totalCostCents: canViewCost
          ? oilLots.totalCostCents
          : sql<number | null>`null::int`,
        receivedDate: oilLots.receivedDate,
        note: oilLots.note,
        createdAt: oilLots.createdAt,
      })
      .from(oilLots)
      .innerJoin(products, eq(products.id, oilLots.productId))
      .orderBy(desc(oilLots.createdAt), desc(oilLots.id))
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(oilLots.id) }).from(oilLots),
  ]);
  return paginatedResult(rows, Number(totals[0]?.total ?? 0), page, pageSize);
}

export async function readOilHistory(
  options: PageOptions = {},
): Promise<PaginatedResult<OilHistoryRow>> {
  const page = parsePage(options.page);
  const pageSize = normalizePageSize(options.pageSize);
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: oilMovements.id,
        productName: products.name,
        type: oilMovements.type,
        deltaMl: oilMovements.quantityDeltaMl,
        // quantity_after_ml is one purchase's oil; people think per perfume.
        leftAfterMl: sql<number>`(
          select sum(earlier.quantity_delta_ml)
          from oil_movements as earlier
          where earlier.product_id = ${oilMovements.productId}
            and (earlier.created_at, earlier.id) <= (${oilMovements.createdAt}, ${oilMovements.id})
        )::int`,
        refType: oilMovements.refType,
        refId: oilMovements.refId,
        note: oilMovements.note,
        createdAt: oilMovements.createdAt,
      })
      .from(oilMovements)
      .innerJoin(products, eq(products.id, oilMovements.productId))
      .orderBy(desc(oilMovements.createdAt), desc(oilMovements.id))
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(oilMovements.id) }).from(oilMovements),
  ]);
  const sources = await loadMovementSources(rows);
  const items = rows.map((row, index): OilHistoryRow => ({
    id: row.id,
    productName: row.productName,
    type: row.type,
    deltaMl: row.deltaMl,
    leftAfterMl: row.leftAfterMl,
    note: row.note,
    createdAt: row.createdAt,
    isFillAhead: row.refType === "bottle_fill",
    source: sources[index] ?? null,
  }));
  return paginatedResult(items, Number(totals[0]?.total ?? 0), page, pageSize);
}
