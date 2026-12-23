"use server";

import {
  adjustSupply,
  asc,
  assignProductSeries,
  count,
  createProductSeries,
  createSeriesProduct,
  createSupplyItem,
  db,
  DomainError,
  eq,
  loadBottleMaterialCosts,
  loadVariantCapacity,
  products,
  productSeries,
  receiveSupply,
  seriesSizes,
  supplyItems,
  updateProductSeries,
  updateSupplyItem,
  upsertSeriesSize,
  type BottleMaterialCost,
} from "@perfume-aura/db";
import {
  adjustSupplySchema,
  assignProductSeriesSchema,
  createSeriesProductSchema,
  createSeriesSchema,
  createSupplySchema,
  receiveSupplySchema,
  seriesSizeSchema,
  updateSeriesSchema,
  updateSupplySchema,
} from "@perfume-aura/validators";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  actionError,
  actionOk,
  type ActionResult,
  zodFieldErrors,
} from "@/lib/action-result";
import { moveSeriesCollection } from "@/lib/commerce-catalog";
import { rupeesToPaise } from "@/lib/money";
import { hasOpsCapability } from "@/lib/ops-access";
import type { PaginatedResult } from "@/lib/pagination";
import { requireCapability } from "@/lib/session";
import { shortId, slugify } from "@/lib/slug";
import { revalidateStockPages } from "@/lib/stock-revalidation";
import {
  readMaterialAlerts,
  readSupplies,
  readSupplyHistory,
  readSupplyUsage,
  type MaterialAlerts,
  type SupplyHistoryRow,
  type SupplyRow,
} from "@/lib/supplies";
import { logError } from "@/lib/log-error";

export type {
  MaterialAlerts,
  OilAlertRow,
  SupplyHistoryRow,
  SupplyKind,
  SupplyRow,
} from "@/lib/supplies";

export type SeriesSizeRow = {
  id: string;
  sizeMl: number;
  defaultRetailCents: number;
  bottleSupplyId: string | null;
  bottleName: string | null;
  boxSupplyId: string | null;
  boxName: string | null;
  /** An archived box stops this size being made until another is chosen. */
  isBoxArchived: boolean;
  isActive: boolean;
};

export type SeriesRow = {
  id: string;
  name: string;
  slug: string;
  oilConcentrationPercent: number;
  oilReorderLevelMl: number;
  status: "active" | "archived";
  productCount: number;
  sizes: SeriesSizeRow[];
};

/** Series, recipe or packaging links changed: what can be made changes with them. */
function revalidateProduction(extra: readonly string[] = []): void {
  revalidateStockPages();
  for (const path of ["/series", ...extra]) revalidatePath(path);
}

function emptyToNull(value: string | undefined | null): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}

function domainFailure(context: string, error: unknown) {
  if (error instanceof DomainError) return actionError(error.message);
  logError(`[${context}]`, error);
  return actionError("Could not save. Try again.");
}

// ── Reads ───────────────────────────────────────────────────────────────────

export async function listSupplies(): Promise<SupplyRow[]> {
  await requireCapability("stock.view");
  return readSupplies();
}

/** Pieces, or ml of base, used by sales in the last 30 days, by item id. */
export async function listSupplyUsage(): Promise<Record<string, number>> {
  await requireCapability("stock.view");
  return readSupplyUsage();
}

export async function listSupplyHistory(opts?: {
  page?: number;
}): Promise<PaginatedResult<SupplyHistoryRow>> {
  const session = await requireCapability("stock.view");
  return readSupplyHistory({
    page: opts?.page,
    canViewCost: hasOpsCapability(session.user.role, "stock.view-cost"),
  });
}

export async function listSeries(): Promise<SeriesRow[]> {
  await requireCapability("catalog.view");
  const [seriesRows, sizeRows, supplies, productCounts] = await Promise.all([
    db
      .select()
      .from(productSeries)
      .orderBy(asc(productSeries.status), asc(productSeries.position), asc(productSeries.name)),
    db.select().from(seriesSizes).orderBy(asc(seriesSizes.sizeMl)),
    db
      .select({ id: supplyItems.id, name: supplyItems.name, status: supplyItems.status })
      .from(supplyItems),
    db
      .select({ seriesId: products.seriesId, total: count(products.id) })
      .from(products)
      .where(eq(products.status, "active"))
      .groupBy(products.seriesId),
  ]);
  const supplyById = new Map(supplies.map((supply) => [supply.id, supply]));
  const linkedItem = (id: string | null) => (id ? supplyById.get(id) : undefined);
  const countBySeries = new Map(
    productCounts.map((row) => [row.seriesId, Number(row.total)]),
  );
  return seriesRows.map((series) => ({
    id: series.id,
    name: series.name,
    slug: series.slug,
    oilConcentrationPercent: series.oilConcentrationPercent,
    oilReorderLevelMl: series.oilReorderLevelMl,
    status: series.status,
    productCount: countBySeries.get(series.id) ?? 0,
    sizes: sizeRows
      .filter((size) => size.seriesId === series.id)
      .map((size) => {
        const bottle = linkedItem(size.bottleSupplyId);
        const box = linkedItem(size.boxSupplyId);
        // An archived bottle cannot be used, so the size needs a new link.
        const hasBottle = bottle?.status === "active";
        return {
          id: size.id,
          sizeMl: size.sizeMl,
          defaultRetailCents: size.defaultRetailCents,
          bottleSupplyId: hasBottle ? bottle.id : null,
          bottleName: hasBottle ? bottle.name : null,
          boxSupplyId: size.boxSupplyId,
          boxName: box?.name ?? null,
          isBoxArchived: box?.status === "archived",
          isActive: size.isActive,
        };
      }),
  }));
}

/**
 * What to buy. A perfume's oil counts as low only after oil was first bought
 * for it, so a new catalog does not raise an alert for every perfume;
 * `oilNeverBought` says how many of those there are.
 */
export async function listMaterialAlerts(): Promise<MaterialAlerts> {
  await requireCapability("stock.view");
  return readMaterialAlerts();
}

/** Active series with their active sizes, for creating a product. */
export async function listSeriesForProductCreate(): Promise<
  {
    id: string;
    name: string;
    oilConcentrationPercent: number;
    sizes: { sizeMl: number; defaultRetailCents: number }[];
  }[]
> {
  await requireCapability("catalog.manage-commercials");
  const [seriesRows, sizeRows] = await Promise.all([
    db
      .select()
      .from(productSeries)
      .where(eq(productSeries.status, "active"))
      .orderBy(asc(productSeries.position), asc(productSeries.name)),
    db
      .select()
      .from(seriesSizes)
      .where(eq(seriesSizes.isActive, true))
      .orderBy(asc(seriesSizes.sizeMl)),
  ]);
  return seriesRows.map((series) => ({
    id: series.id,
    name: series.name,
    oilConcentrationPercent: series.oilConcentrationPercent,
    sizes: sizeRows
      .filter((size) => size.seriesId === series.id)
      .map((size) => ({ sizeMl: size.sizeMl, defaultRetailCents: size.defaultRetailCents })),
  }));
}

export async function listActiveSeriesOptions(): Promise<{ id: string; name: string }[]> {
  await requireCapability("catalog.view");
  return db
    .select({ id: productSeries.id, name: productSeries.name })
    .from(productSeries)
    .where(eq(productSeries.status, "active"))
    .orderBy(asc(productSeries.position), asc(productSeries.name));
}

/** Oil and base per bottle, and how many more each variant can make now. */
export type VariantCapacityRow = {
  seriesName: string | null;
  concentrationPercent: number | null;
  oilMlPerBottle: number | null;
  baseMlPerBottle: number | null;
  canMake: number;
  limitedBy: "oil" | "base" | "bottle" | "box" | null;
  blocker: string | null;
};

const variantIdsSchema = z.array(z.string().uuid()).max(200);

/** What the materials in one bottle cost, by size; only for people who may see cost. */
export async function listBottleMaterialCosts(
  variantIds: readonly string[],
): Promise<Record<string, BottleMaterialCost>> {
  await requireCapability("stock.view-cost");
  return Object.fromEntries(await loadBottleMaterialCosts(variantIdsSchema.parse(variantIds)));
}

export async function listVariantCapacity(
  variantIds: readonly string[],
): Promise<Record<string, VariantCapacityRow>> {
  await requireCapability("catalog.view");
  const ids = variantIdsSchema.parse(variantIds);
  const capacity = await loadVariantCapacity(ids);
  return Object.fromEntries(
    [...capacity].map(([variantId, row]) => [
      variantId,
      {
        seriesName: row.seriesName,
        concentrationPercent: row.concentrationPercent,
        oilMlPerBottle: row.recipe?.oilMl ?? null,
        baseMlPerBottle: row.recipe?.baseMl ?? null,
        canMake: row.canMake,
        limitedBy: row.limitedBy,
        blocker: row.blocker,
      },
    ]),
  );
}

// ── Series ──────────────────────────────────────────────────────────────────

export async function createSeriesAction(
  raw: unknown,
): Promise<ActionResult<{ seriesId: string }>> {
  try {
    await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = createSeriesSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  try {
    const created = await createProductSeries(parsed.data);
    revalidateProduction();
    return actionOk(created);
  } catch (error) {
    if (error instanceof DomainError && error.code === "SLUG_CONFLICT") {
      return actionError(error.message, { slug: ["Another series already has this name"] });
    }
    return domainFailure("createSeries", error);
  }
}

export async function updateSeriesAction(raw: unknown): Promise<ActionResult> {
  try {
    await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = updateSeriesSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  try {
    await updateProductSeries(parsed.data);
    revalidateProduction();
    return actionOk();
  } catch (error) {
    return domainFailure("updateSeries", error);
  }
}

export async function saveSeriesSizeAction(raw: unknown): Promise<ActionResult> {
  let session;
  try {
    session = await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = seriesSizeSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  try {
    await upsertSeriesSize({
      actorUserId: session.user.id,
      seriesId: data.seriesId,
      sizeMl: data.sizeMl,
      isNew: data.isNew,
      defaultRetailCents: rupeesToPaise(data.defaultRetail),
      bottleSupplyId: data.bottleSupplyId || null,
      boxSupplyId: data.boxSupplyId || null,
      isActive: data.isActive,
    });
    revalidateProduction();
    return actionOk();
  } catch (error) {
    return domainFailure("saveSeriesSize", error);
  }
}

// ── Products in a series ────────────────────────────────────────────────────

export async function createSeriesProductAction(
  raw: unknown,
): Promise<ActionResult<{ productId: string }>> {
  let session;
  try {
    session = await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = createSeriesProductSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  try {
    const base = slugify(data.name);
    const [taken] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, base))
      .limit(1);
    const created = await createSeriesProduct({
      actorUserId: session.user.id,
      name: data.name.trim(),
      slug: taken ? `${base}-${shortId(6)}` : base,
      brand: emptyToNull(data.brand),
      category: emptyToNull(data.category),
      description: emptyToNull(data.description),
      seriesId: data.seriesId,
      variants: data.variants.map((variant) => ({
        sizeMl: variant.sizeMl,
        sku: variant.sku.trim(),
        retailCents: rupeesToPaise(variant.retail),
        costCents: rupeesToPaise(variant.cost),
        reorderLevel: 0,
      })),
    });
    revalidateProduction(["/commerce/catalog"]);
    return actionOk({ productId: created.productId });
  } catch (error) {
    if (error instanceof DomainError && error.code === "SKU_CONFLICT") {
      return actionError(error.message);
    }
    return domainFailure("createSeriesProduct", error);
  }
}

export async function assignProductSeriesAction(raw: unknown): Promise<ActionResult> {
  try {
    await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = assignProductSeriesSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  try {
    const { productId } = parsed.data;
    // The website's series page follows in the same transaction, or not at all.
    await assignProductSeries(
      { productId, seriesId: parsed.data.seriesId || null },
      (transaction) => moveSeriesCollection(transaction, productId),
    );
    revalidateProduction(["/commerce/catalog", `/commerce/catalog/${productId}`]);
    return actionOk();
  } catch (error) {
    return domainFailure("assignProductSeries", error);
  }
}

// ── Supplies ────────────────────────────────────────────────────────────────

export async function createSupplyAction(
  raw: unknown,
): Promise<ActionResult<{ supplyId: string }>> {
  try {
    await requireCapability("stock.adjust");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = createSupplySchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  try {
    const created = await createSupplyItem({
      kind: data.kind,
      name: data.name,
      sizeMl: data.kind === "base" ? null : (data.sizeMl ?? null),
      reorderLevel: data.reorderLevel,
    });
    revalidateProduction();
    return actionOk(created);
  } catch (error) {
    return domainFailure("createSupply", error);
  }
}

export async function updateSupplyAction(raw: unknown): Promise<ActionResult> {
  try {
    await requireCapability("stock.adjust");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = updateSupplySchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  try {
    await updateSupplyItem({ ...data, sizeMl: data.sizeMl ?? null });
    revalidateProduction();
    return actionOk();
  } catch (error) {
    return domainFailure("updateSupply", error);
  }
}

export async function receiveSupplyAction(
  raw: unknown,
): Promise<ActionResult<{ quantityAfter: number }>> {
  let session;
  try {
    session = await requireCapability("stock.receive");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = receiveSupplySchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  const canViewCost = hasOpsCapability(session.user.role, "stock.view-cost");
  if (data.totalCost !== undefined && !canViewCost) {
    return actionError("Only an owner can record purchase costs");
  }
  try {
    const result = await receiveSupply({
      supplyId: data.supplyId,
      quantity: data.quantity,
      totalCostCents:
        canViewCost && data.totalCost !== undefined
          ? rupeesToPaise(data.totalCost)
          : null,
      supplierName: emptyToNull(data.supplierName),
      note: emptyToNull(data.note),
      userId: session.user.id,
      idempotencyKey: data.idempotencyKey,
    });
    revalidateStockPages();
    return actionOk({ quantityAfter: result.quantityAfter });
  } catch (error) {
    return domainFailure("receiveSupply", error);
  }
}

export async function adjustSupplyAction(
  raw: unknown,
): Promise<ActionResult<{ quantityAfter: number }>> {
  let session;
  try {
    session = await requireCapability("stock.adjust");
  } catch {
    return actionError("You must be signed in");
  }
  const parsed = adjustSupplySchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  try {
    const result = await adjustSupply({
      supplyId: data.supplyId,
      quantityDelta: data.countedQuantity - data.recordedQuantity,
      expectedOnHand: data.recordedQuantity,
      note: data.note,
      userId: session.user.id,
      idempotencyKey: data.idempotencyKey,
    });
    revalidateStockPages();
    return actionOk({ quantityAfter: result.quantityAfter });
  } catch (error) {
    return domainFailure("adjustSupply", error);
  }
}
