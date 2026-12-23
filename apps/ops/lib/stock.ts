"use server";

import {
  and,
  applyMovement,
  count,
  db,
  desc,
  eq,
  gt,
  InventoryError,
  lte,
  oilLots,
  or,
  productSeries,
  productVariants,
  products,
  sql,
  stockMovements,
  supplyItems,
} from "@perfume-aura/db";
import {
  receiveStockSchema,
  adjustStockSchema,
  type ReceiveStockInput,
  type AdjustStockInput,
} from "@perfume-aura/validators";
import { revalidatePath } from "next/cache";
import { hasOpsCapability } from "@/lib/ops-access";
import { requireCapability } from "@/lib/session";
import {
  actionError,
  actionOk,
  type ActionResult,
  zodFieldErrors,
} from "@/lib/action-result";
import { revalidateCommittedStockMutation } from "@/lib/stock-revalidation";
import {
  normalizePageSize,
  pageOffset,
  paginatedResult,
  parsePage,
  type PaginatedResult,
} from "@/lib/pagination";

export type LowStockRow = {
  variantId: string;
  productId: string;
  productName: string;
  brand: string | null;
  sku: string;
  sizeMl: number;
  quantityOnHand: number;
  reorderLevel: number;
  costCents: number | null;
};

export type MovementRow = {
  id: string;
  variantId: string;
  type: string;
  quantityDelta: number;
  quantityAfter: number;
  note: string | null;
  unitCostCents: number | null;
  costBasis: "snapshot" | "legacy_current" | null;
  createdAt: Date;
  sku: string;
  productName: string;
  sizeMl: number;
};

export type DashboardStats = {
  productCount: number;
  totalUnits: number;
  lowStockCount: number;
  inventoryCostCents: number | null;
};

/**
 * Series perfumes are made at sale, so an empty shelf is normal for them; they
 * count as low only when a reorder level was set. Their oil and packaging
 * raise material alerts instead.
 */
const tracksFinishedStock = or(
  sql`${products.seriesId} IS NULL`,
  gt(productVariants.reorderLevel, 0),
);

export async function listLowStock(): Promise<LowStockRow[]> {
  const session = await requireCapability("stock.view");
  const canViewCost = hasOpsCapability(session.user.role, "stock.view-cost");

  const rows = await db
    .select({
      variantId: productVariants.id,
      productId: products.id,
      productName: products.name,
      brand: products.brand,
      sku: productVariants.sku,
      sizeMl: productVariants.sizeMl,
      quantityOnHand: productVariants.quantityOnHand,
      reorderLevel: productVariants.reorderLevel,
      costCents: canViewCost
        ? productVariants.costCents
        : sql<number | null>`null::int`,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(
      and(
        eq(productVariants.status, "active"),
        eq(products.status, "active"),
        // qty <= reorder (includes reorder 0 when stock is 0)
        lte(productVariants.quantityOnHand, productVariants.reorderLevel),
        tracksFinishedStock,
      ),
    )
    .orderBy(productVariants.quantityOnHand, products.name);

  return rows;
}

export async function listRecentMovements(opts?: {
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<MovementRow>> {
  const session = await requireCapability("stock.view");
  const canViewCost = hasOpsCapability(session.user.role, "stock.view-cost");

  const page = parsePage(opts?.page);
  const pageSize = normalizePageSize(opts?.pageSize);
  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: stockMovements.id,
        variantId: stockMovements.variantId,
        type: stockMovements.type,
        quantityDelta: stockMovements.quantityDelta,
        quantityAfter: stockMovements.quantityAfter,
        note: stockMovements.note,
        unitCostCents: canViewCost
          ? stockMovements.unitCostCents
          : sql<number | null>`null::int`,
        costBasis: canViewCost
          ? stockMovements.costBasis
          : sql<"snapshot" | "legacy_current" | null>`null::text`,
        createdAt: stockMovements.createdAt,
        sku: productVariants.sku,
        productName: products.name,
        sizeMl: productVariants.sizeMl,
      })
      .from(stockMovements)
      .innerJoin(
        productVariants,
        eq(productVariants.id, stockMovements.variantId),
      )
      .innerJoin(products, eq(products.id, productVariants.productId))
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(stockMovements.id) }).from(stockMovements),
  ]);

  return paginatedResult(
    rows,
    Number(totalRows[0]?.total ?? 0),
    page,
    pageSize,
  );
}

/**
 * How many lines "What to buy" shows: ready bottles, packaging, base and oil at
 * their reorder level. One query, because every page's menu asks for it.
 */
export async function getLowStockCount(): Promise<number> {
  await requireCapability("stock.view");
  const lowBottles = db
    .select({ total: sql<number>`count(*)` })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(
      and(
        eq(productVariants.status, "active"),
        eq(products.status, "active"),
        lte(productVariants.quantityOnHand, productVariants.reorderLevel),
        tracksFinishedStock,
      ),
    );
  const lowSupplies = db
    .select({ total: sql<number>`count(*)` })
    .from(supplyItems)
    .where(
      and(
        eq(supplyItems.status, "active"),
        sql`${supplyItems.quantityOnHand} - ${supplyItems.reservedQuantity} <= ${supplyItems.reorderLevel}`,
      ),
    );
  const oilByProduct = db
    .select({ id: products.id })
    .from(oilLots)
    .innerJoin(products, eq(products.id, oilLots.productId))
    .innerJoin(productSeries, eq(productSeries.id, products.seriesId))
    .where(and(eq(products.status, "active"), eq(productSeries.status, "active")))
    .groupBy(products.id, productSeries.id)
    .having(
      sql`sum(${oilLots.remainingQuantityMl} - ${oilLots.reservedQuantityMl}) <= ${productSeries.oilReorderLevelMl}`,
    );
  const result = await db.execute<{ total: number }>(
    sql`select ((${lowBottles}) + (${lowSupplies}) + (select count(*) from (${oilByProduct}) low_oil))::int as total`,
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const session = await requireCapability("dashboard.view");
  const canViewCost = hasOpsCapability(session.user.role, "stock.view-cost");

  const [[productRow], [stockRow], lowStockCount] = await Promise.all([
    db
      .select({
        productCount: sql<number>`count(*)::int`,
      })
      .from(products)
      .where(eq(products.status, "active")),
    db
      .select({
        totalUnits: sql<number>`coalesce(sum(${productVariants.quantityOnHand}), 0)::int`,
        inventoryCostCents: canViewCost
          ? sql<number>`coalesce(sum(${productVariants.quantityOnHand} * ${productVariants.costCents}), 0)::bigint`
          : sql<number | null>`null::bigint`,
      })
      .from(productVariants)
      .where(eq(productVariants.status, "active")),
    getLowStockCount(),
  ]);

  return {
    productCount: Number(productRow?.productCount ?? 0),
    totalUnits: Number(stockRow?.totalUnits ?? 0),
    lowStockCount,
    inventoryCostCents: canViewCost
      ? Number(stockRow?.inventoryCostCents ?? 0)
      : null,
  };
}

function revalidateStockPaths(productId: string) {
  revalidateCommittedStockMutation(
    productId,
    revalidatePath,
    (error, path) => {
      console.error(`[stock action] revalidation failed for ${path}`, error);
    },
  );
}

export async function receiveStockAction(
  raw: unknown,
): Promise<ActionResult<{ quantityAfter: number }>> {
  let session;
  try {
    session = await requireCapability("stock.receive");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = receiveStockSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  const {
    idempotencyKey,
    variantId,
    quantity,
    note,
  }: ReceiveStockInput = parsed.data;

  let result: Awaited<ReturnType<typeof applyMovement>>;
  try {
    result = await applyMovement({
      variantId,
      type: "receive",
      quantity,
      note: note?.trim() || undefined,
      userId: session.user.id,
      idempotencyKey,
    });
  } catch (err) {
    return movementError(err);
  }

  revalidateStockPaths(result.productId);
  return actionOk({ quantityAfter: result.quantityAfter });
}

export async function adjustStockAction(
  raw: unknown,
): Promise<ActionResult<{ quantityAfter: number }>> {
  let session;
  try {
    session = await requireCapability("stock.adjust");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = adjustStockSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  const {
    idempotencyKey,
    variantId,
    quantityDelta,
    note,
  }: AdjustStockInput = parsed.data;

  let result: Awaited<ReturnType<typeof applyMovement>>;
  try {
    result = await applyMovement({
      variantId,
      type: "adjust",
      quantityDelta,
      note: note.trim(),
      userId: session.user.id,
      idempotencyKey,
    });
  } catch (err) {
    return movementError(err);
  }

  revalidateStockPaths(result.productId);
  return actionOk({ quantityAfter: result.quantityAfter });
}

function movementError(err: unknown): ActionResult<never> {
  if (err instanceof InventoryError) {
    return actionError(err.message);
  }
  console.error("[stock action]", err);
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes("ECONNREFUSED") ||
    msg.includes("connect") ||
    msg.includes("DATABASE_URL")
  ) {
    return actionError("Database unavailable. Check DATABASE_URL.");
  }
  if (msg.includes("MAIN not found")) {
    return actionError(
      "Location MAIN is missing. Run: pnpm --filter @perfume-aura/db seed",
    );
  }
  return actionError("Stock update failed. Please try again.");
}
