/**
 * Reads of packaging and the base mixture. A plain module, not "use server": it
 * takes what the viewer may see, so only the authorized callers in
 * `production.ts` reach it.
 */
import {
  and,
  asc,
  businessPeriodBounds,
  count,
  db,
  desc,
  eq,
  gte,
  oilLots,
  products,
  productSeries,
  sql,
  supplyItems,
  supplyMovements,
} from "@perfume-aura/db";
import { freeOilMl, lowOil, lowSupply } from "./low-stock";
import { loadMovementSources, type MovementSource } from "./movement-source";
import {
  normalizePageSize,
  pageOffset,
  paginatedResult,
  parsePage,
  type PaginatedResult,
} from "./pagination";

export type SupplyKind = "bottle" | "box" | "base";

export type SupplyRow = {
  id: string;
  kind: SupplyKind;
  name: string;
  sizeMl: number | null;
  quantityOnHand: number;
  /** Part of quantityOnHand held for open website checkouts. */
  reservedQuantity: number;
  reorderLevel: number;
  status: "active" | "archived";
  version: number;
  isLow: boolean;
};

export type SupplyHistoryRow = {
  id: string;
  supplyName: string;
  kind: SupplyKind;
  type: "receive" | "sale" | "adjust";
  quantityDelta: number;
  quantityAfter: number;
  totalCostCents: number | null;
  supplierName: string | null;
  note: string | null;
  createdAt: Date;
  source: MovementSource | null;
};

export type OilAlertRow = {
  productId: string;
  productName: string;
  seriesName: string;
  availableMl: number;
  reorderLevelMl: number;
};

export type MaterialAlerts = {
  supplies: SupplyRow[];
  oil: OilAlertRow[];
  /** Active perfumes that never had oil bought for them. */
  oilNeverBought: number;
};

const supplyFields = {
  id: supplyItems.id,
  kind: supplyItems.kind,
  name: supplyItems.name,
  sizeMl: supplyItems.sizeMl,
  quantityOnHand: supplyItems.quantityOnHand,
  reservedQuantity: supplyItems.reservedQuantity,
  reorderLevel: supplyItems.reorderLevel,
  status: supplyItems.status,
  version: supplyItems.version,
  isLow: sql<boolean>`(${lowSupply})`,
};

export async function readSupplies(): Promise<SupplyRow[]> {
  return db
    .select(supplyFields)
    .from(supplyItems)
    .orderBy(
      asc(supplyItems.status),
      asc(supplyItems.kind),
      asc(supplyItems.sizeMl),
      asc(supplyItems.name),
      asc(supplyItems.id),
    );
}

/** Pieces, or ml of base, that sales used per item over the last 30 days. */
export async function readSupplyUsage(): Promise<Record<string, number>> {
  const rows = await db
    .select({
      supplyId: supplyMovements.supplyId,
      used: sql<number>`-sum(${supplyMovements.quantityDelta})::int`,
    })
    .from(supplyMovements)
    .where(
      and(
        eq(supplyMovements.type, "sale"),
        gte(supplyMovements.createdAt, businessPeriodBounds(30).from),
      ),
    )
    .groupBy(supplyMovements.supplyId);
  return Object.fromEntries(rows.map((row) => [row.supplyId, Number(row.used)]));
}

export async function readSupplyHistory(opts: {
  page?: number;
  pageSize?: number;
  canViewCost: boolean;
}): Promise<PaginatedResult<SupplyHistoryRow>> {
  const page = parsePage(opts.page);
  const pageSize = normalizePageSize(opts.pageSize);
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: supplyMovements.id,
        supplyName: supplyItems.name,
        kind: supplyItems.kind,
        type: supplyMovements.type,
        quantityDelta: supplyMovements.quantityDelta,
        quantityAfter: supplyMovements.quantityAfter,
        totalCostCents: opts.canViewCost
          ? supplyMovements.totalCostCents
          : sql<number | null>`null::int`,
        supplierName: supplyMovements.supplierName,
        refType: supplyMovements.refType,
        refId: supplyMovements.refId,
        note: supplyMovements.note,
        createdAt: supplyMovements.createdAt,
      })
      .from(supplyMovements)
      .innerJoin(supplyItems, eq(supplyItems.id, supplyMovements.supplyId))
      .orderBy(desc(supplyMovements.createdAt), desc(supplyMovements.id))
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(supplyMovements.id) }).from(supplyMovements),
  ]);
  const sources = await loadMovementSources(rows);
  return paginatedResult(
    rows.map((row, index) => ({ ...row, source: sources[index] ?? null })),
    Number(totals[0]?.total ?? 0),
    page,
    pageSize,
  );
}

/** Oil, base and packaging to buy; the same rules as the menu badge. */
export async function readMaterialAlerts(): Promise<MaterialAlerts> {
  const isSold = and(eq(products.status, "active"), eq(productSeries.status, "active"));
  const [supplies, oil, neverBought] = await Promise.all([
    db
      .select(supplyFields)
      .from(supplyItems)
      .where(lowSupply)
      .orderBy(
        asc(supplyItems.kind),
        asc(supplyItems.sizeMl),
        asc(supplyItems.name),
        asc(supplyItems.id),
      ),
    db
      .select({
        productId: products.id,
        productName: products.name,
        seriesName: productSeries.name,
        availableMl: freeOilMl,
        reorderLevelMl: productSeries.oilReorderLevelMl,
      })
      .from(oilLots)
      .innerJoin(products, eq(products.id, oilLots.productId))
      .innerJoin(productSeries, eq(productSeries.id, products.seriesId))
      .where(isSold)
      .groupBy(products.id, productSeries.id)
      .having(lowOil)
      .orderBy(asc(products.name), asc(products.id)),
    db
      .select({ total: count(products.id) })
      .from(products)
      .innerJoin(productSeries, eq(productSeries.id, products.seriesId))
      .where(
        and(
          isSold,
          sql`not exists (select 1 from ${oilLots} where ${oilLots.productId} = ${products.id})`,
        ),
      ),
  ]);
  return { supplies, oil, oilNeverBought: Number(neverBought[0]?.total ?? 0) };
}
