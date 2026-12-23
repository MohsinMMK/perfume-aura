"use server";

import {
  and,
  archiveProductVariant,
  archiveProduct,
  asc,
  count,
  createProductVariant,
  createProductWithInitialVariant,
  db,
  desc,
  DomainError,
  eq,
  ilike,
  isNull,
  oilLots,
  or,
  postgresSqlState,
  products,
  productSeries,
  productVariants,
  reactivateProduct,
  reactivateProductVariant,
  sql,
  updateProduct,
  updateProductVariant,
} from "@perfume-aura/db";
import {
  createProductSchema,
  createVariantSchema,
  archiveProductSchema,
  reactivateProductSchema,
  updateProductSchema,
  updateVariantSchema,
  variantLifecycleSchema,
  type CreateProductInput,
  type CreateVariantInput,
  type UpdateProductInput,
  type UpdateVariantInput,
} from "@perfume-aura/validators";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasOpsCapability } from "@/lib/ops-access";
import { requireCapability } from "@/lib/session";
import {
  actionError,
  actionOk,
  type ActionResult,
  zodFieldErrors,
} from "@/lib/action-result";
import { rupeesToPaise } from "@/lib/money";
import { likePattern } from "@/lib/commerce-search";
import { readWebsiteStates, type WebsiteState } from "@/lib/commerce-website-state";
import {
  readPerfumeActivity,
  readPerfumeStock,
  type PerfumeActivity,
  type PerfumeSize,
} from "@/lib/perfume-summary";
import {
  normalizePageSize,
  pageOffset,
  paginatedResult,
  parsePage,
  type PaginatedResult,
} from "@/lib/pagination";
import { sortOrder } from "@/lib/sort-order";
import type { Sort } from "@/lib/table-sort";
import { lowBottle } from "@/lib/low-stock";
import { shortId, slugify } from "@/lib/slug";
import { logError } from "@/lib/log-error";

export type ProductListItem = {
  id: string;
  name: string;
  seriesName: string | null;
  status: "active" | "archived";
  /** Active sizes; the price is null for anyone who may not see prices. */
  sizes: PerfumeSize[];
  /** Null for a perfume outside a series: no oil is kept for it. */
  oilLeftMl: number | null;
  readyBottles: number;
  website: WebsiteState | null;
};

export type VariantRow = {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  sizeMl: number;
  costCents: number | null;
  retailCents: number | null;
  quantityOnHand: number;
  qtyReserved: number;
  reorderLevel: number;
  isLow: boolean;
  version: number;
  status: "active" | "archived";
};

export type ProductDetail = {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  status: "active" | "archived";
  seriesId: string | null;
  seriesName: string | null;
  createdAt: Date;
  updatedAt: Date;
  variants: VariantRow[];
};

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  const existing = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.slug, base))
    .limit(1);

  if (!existing[0]) return base;
  return `${base}-${shortId(6)}`;
}

export type ListProductsFilter = {
  /** Free-text match on name, brand, category, or any item code. */
  q?: string;
  /** Default: active only. Use "all" to include archived. */
  status?: "active" | "archived" | "all";
  /** A series id, or "none" for perfumes outside every series. */
  series?: string;
  sort?: Sort<"perfumes">;
  page?: number;
  pageSize?: number;
};

/** One page of perfumes, by name. Throws on DB failure (pages catch). */
export async function listProducts(
  filter: ListProductsFilter = {},
): Promise<PaginatedResult<ProductListItem>> {
  const session = await requireCapability("catalog.view");

  const status = filter.status ?? "active";
  const page = parsePage(filter.page);
  const pageSize = normalizePageSize(filter.pageSize);
  const pattern = likePattern(filter.q);
  const inSeries = z.string().uuid().safeParse(filter.series);
  const where = and(
    status === "all" ? undefined : eq(products.status, status),
    filter.series === "none" ? isNull(products.seriesId) : undefined,
    inSeries.success ? eq(products.seriesId, inSeries.data) : undefined,
    pattern
      ? or(
          ilike(products.name, pattern),
          ilike(products.brand, pattern),
          ilike(products.category, pattern),
          sql`exists (
            select 1 from ${productVariants}
            where ${productVariants.productId} = ${products.id}
              and ${productVariants.sku} ilike ${pattern}
          )`,
        )
      : undefined,
  );

  const [rows, totals] = await Promise.all([
    db
      .select({
        id: products.id,
        name: products.name,
        status: products.status,
        seriesName: productSeries.name,
      })
      .from(products)
      .leftJoin(productSeries, eq(productSeries.id, products.seriesId))
      .where(where)
      .orderBy(
        ...sortOrder(filter.sort, {
          name: products.name,
          // Without a series the oil column is empty, so it goes last.
          oil: sql`case when ${products.seriesId} is not null then (
            select coalesce(sum(${oilLots.remainingQuantityMl}), 0)
            from ${oilLots} where ${oilLots.productId} = ${products.id}
          ) end`,
          ready: sql`(
            select coalesce(sum(${productVariants.quantityOnHand}), 0)
            from ${productVariants}
            where ${productVariants.productId} = ${products.id}
              and ${productVariants.status} = 'active'
          )`,
        }),
        asc(products.name),
        desc(products.id),
      )
      .limit(pageSize)
      .offset(pageOffset(page, pageSize)),
    db.select({ total: count(products.id) }).from(products).where(where),
  ]);

  const ids = rows.map((row) => row.id);
  const [stock, website] = await Promise.all([
    readPerfumeStock(ids, {
      canViewPrice: hasOpsCapability(session.user.role, "catalog.manage-commercials"),
    }),
    readWebsiteStates(ids),
  ]);
  return paginatedResult(
    rows.map((row) => ({
      ...row,
      sizes: stock.sizes.get(row.id) ?? [],
      readyBottles: stock.readyBottles.get(row.id) ?? 0,
      oilLeftMl: row.seriesName === null ? null : (stock.oilLeftMl.get(row.id) ?? 0),
      website: website.get(row.id) ?? null,
    })),
    Number(totals[0]?.total ?? 0),
    page,
    pageSize,
  );
}

/** What was sold and what is left of one perfume, and who ordered it online. */
export async function getPerfumeActivity(id: string): Promise<PerfumeActivity> {
  const session = await requireCapability("catalog.view");
  return readPerfumeActivity(z.string().uuid().parse(id), {
    canViewOrders: hasOpsCapability(session.user.role, "commerce.view"),
  });
}

export async function getProduct(id: string): Promise<ProductDetail | null> {
  const session = await requireCapability("catalog.view");
  if (!z.string().uuid().safeParse(id).success) return null;
  const canManageCommercials = hasOpsCapability(
    session.user.role,
    "catalog.manage-commercials",
  );

  const productQuery = db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      brand: products.brand,
      category: products.category,
      description: products.description,
      status: products.status,
      seriesId: products.seriesId,
      seriesName: productSeries.name,
      createdAt: products.createdAt,
      updatedAt: products.updatedAt,
    })
    .from(products)
    .leftJoin(productSeries, eq(productSeries.id, products.seriesId))
    .where(eq(products.id, id))
    .limit(1);
  const variantQuery = db
    .select({
      id: productVariants.id,
      productId: productVariants.productId,
      sku: productVariants.sku,
      barcode: productVariants.barcode,
      sizeMl: productVariants.sizeMl,
      costCents: canManageCommercials
        ? productVariants.costCents
        : sql<number | null>`null::int`,
      retailCents: canManageCommercials
        ? productVariants.retailCents
        : sql<number | null>`null::int`,
      quantityOnHand: productVariants.quantityOnHand,
      qtyReserved: productVariants.qtyReserved,
      reorderLevel: productVariants.reorderLevel,
      isLow: sql<boolean>`coalesce(${lowBottle}, false)`,
      version: productVariants.version,
      status: productVariants.status,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(productVariants.productId, id))
    .orderBy(productVariants.sizeMl, productVariants.id);
  const [[product], variants] = await Promise.all([productQuery, variantQuery]);
  if (!product) return null;

  return { ...product, variants };
}

function emptyToNull(value: string | undefined | null): string | null {
  if (value === undefined || value === null) return null;
  const t = value.trim();
  return t.length === 0 ? null : t;
}

export async function createProductAction(
  raw: unknown,
): Promise<ActionResult<{ productId: string }>> {
  let session;
  try {
    session = await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = createProductSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  const data: CreateProductInput = parsed.data;

  try {
    const slug = await uniqueSlug(data.name);

    const created = await createProductWithInitialVariant({
      actorUserId: session.user.id,
      name: data.name.trim(),
      slug,
      brand: emptyToNull(data.brand),
      category: emptyToNull(data.category),
      description: emptyToNull(data.description),
      initialVariant:
        data.withVariant !== false && data.sku
          ? {
              sku: data.sku.trim(),
              barcode: emptyToNull(data.barcode),
              sizeMl: Number(data.sizeMl),
              costCents: rupeesToPaise(Number(data.cost ?? 0)),
              retailCents: rupeesToPaise(Number(data.retail ?? 0)),
              reorderLevel: Number(data.reorderLevel ?? 0),
            }
          : undefined,
    });

    revalidateProductPaths(created.productId);

    return actionOk({ productId: created.productId });
  } catch (err) {
    logError("[createProductAction]", err);
    if (err instanceof DomainError) {
      if (err.code === "SKU_CONFLICT") {
        return actionError(err.message, {
          sku: ["Another size already uses this item code"],
        });
      }
      return actionError(err.message);
    }
    return actionError(dbErrorMessage(err));
  }
}

export async function createVariantAction(
  raw: unknown,
): Promise<ActionResult<{ variantId: string }>> {
  let session;
  try {
    session = await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = createVariantSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  const data: CreateVariantInput = parsed.data;

  try {
    const variant = await createProductVariant(data.productId, {
        actorUserId: session.user.id,
        sku: data.sku.trim(),
        barcode: emptyToNull(data.barcode),
        sizeMl: data.sizeMl,
        costCents: rupeesToPaise(data.cost),
        retailCents: rupeesToPaise(data.retail),
        reorderLevel: data.reorderLevel ?? 0,
      });

    revalidateProductPaths(data.productId);

    return actionOk({ variantId: variant.variantId });
  } catch (err) {
    logError("[createVariantAction]", err);
    if (err instanceof DomainError) {
      if (err.code === "SKU_CONFLICT") {
        return actionError(err.message, {
          sku: ["Another size already uses this item code"],
        });
      }
      return actionError(err.message);
    }
    return actionError(dbErrorMessage(err));
  }
}

export async function archiveProductAction(
  raw: unknown,
): Promise<ActionResult> {
  try {
    await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = archiveProductSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("This perfume was not found");
  }

  try {
    await archiveProduct(parsed.data.productId, {
      expectedUpdatedAt: new Date(parsed.data.expectedUpdatedAt),
    });

    revalidateProductPaths(parsed.data.productId);

    return actionOk();
  } catch (err) {
    logError("[archiveProductAction]", err);
    if (err instanceof DomainError) return actionError(err.message);
    return actionError(dbErrorMessage(err));
  }
}

export async function updateProductAction(
  raw: unknown,
): Promise<ActionResult<{ updatedAt: string }>> {
  try {
    await requireCapability("catalog.edit-content");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = updateProductSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data: UpdateProductInput = parsed.data;

  try {
    const result = await updateProduct({
      productId: data.productId,
      expectedUpdatedAt: new Date(data.expectedUpdatedAt),
      name: data.name,
      brand: emptyToNull(data.brand),
      category: emptyToNull(data.category),
      description: emptyToNull(data.description),
    });
    revalidateProductPaths(data.productId);
    return actionOk({ updatedAt: result.updatedAt.toISOString() });
  } catch (error) {
    return productActionFailure(error, "Could not save this perfume");
  }
}

export async function reactivateProductAction(
  raw: unknown,
): Promise<ActionResult<{ updatedAt: string }>> {
  try {
    await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = reactivateProductSchema.safeParse(raw);
  if (!parsed.success) return actionError("This perfume was not found");

  try {
    const result = await reactivateProduct({
      productId: parsed.data.productId,
      expectedUpdatedAt: new Date(parsed.data.expectedUpdatedAt),
    });
    revalidateProductPaths(parsed.data.productId);
    return actionOk({ updatedAt: result.updatedAt.toISOString() });
  } catch (error) {
    return productActionFailure(error, "Could not bring this perfume back");
  }
}

export async function updateVariantAction(
  raw: unknown,
): Promise<ActionResult<{ version: number }>> {
  let session;
  try {
    session = await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = updateVariantSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data: UpdateVariantInput = parsed.data;

  try {
    const result = await updateProductVariant({
      actorUserId: session.user.id,
      productId: data.productId,
      variantId: data.variantId,
      expectedVersion: data.expectedVersion,
      sku: data.sku.trim(),
      barcode: emptyToNull(data.barcode),
      sizeMl: data.sizeMl,
      costCents: rupeesToPaise(data.cost),
      retailCents: rupeesToPaise(data.retail),
      reorderLevel: data.reorderLevel,
    });
    revalidateProductPaths(data.productId);
    return actionOk({ version: result.version });
  } catch (error) {
    if (error instanceof DomainError && error.code === "SKU_CONFLICT") {
      return actionError(error.message, {
        sku: ["Another size already uses this item code"],
      });
    }
    return productActionFailure(error, "Could not save this size");
  }
}

export async function archiveVariantAction(
  raw: unknown,
): Promise<ActionResult<{ version: number }>> {
  return setVariantStatusAction(raw, "archived");
}

export async function reactivateVariantAction(
  raw: unknown,
): Promise<ActionResult<{ version: number }>> {
  return setVariantStatusAction(raw, "active");
}

async function setVariantStatusAction(
  raw: unknown,
  status: "active" | "archived",
): Promise<ActionResult<{ version: number }>> {
  try {
    await requireCapability("catalog.manage-commercials");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = variantLifecycleSchema.safeParse(raw);
  if (!parsed.success) return actionError("This size was not found");

  try {
    const operation =
      status === "active" ? reactivateProductVariant : archiveProductVariant;
    const result = await operation(parsed.data);
    revalidateProductPaths(parsed.data.productId);
    return actionOk({ version: result.version });
  } catch (error) {
    return productActionFailure(
      error,
      status === "active"
        ? "Could not bring this size back"
        : "Could not archive this size",
    );
  }
}

function revalidateProductPaths(productId: string): void {
  revalidatePath("/products");
  revalidatePath(`/products/${productId}`);
  revalidatePath("/stock");
  revalidatePath("/stock/low");
  revalidatePath("/stock/oil");
  revalidatePath("/series");
  revalidatePath("/dashboard");
  revalidatePath("/finance");
  revalidatePath("/invoices");
  revalidatePath("/sales/new");
  revalidatePath("/commerce/catalog");
  revalidatePath(`/commerce/catalog/${productId}`);
}

function productActionFailure(
  error: unknown,
  fallback: string,
): ActionResult<never> {
  if (error instanceof DomainError) return actionError(error.message);
  logError(`[product-action] ${fallback}`, error);
  return actionError(dbErrorMessage(error));
}

/** Active variants for stock forms (label + id). */
export async function listActiveVariantsForSelect(): Promise<
  {
    id: string;
    label: string;
    quantityOnHand: number;
    productName: string;
    sku: string;
    retailCents: number;
  }[]
> {
  await requireCapability("invoices.draft");

  const rows = await db
    .select({
      id: productVariants.id,
      sku: productVariants.sku,
      sizeMl: productVariants.sizeMl,
      quantityOnHand: productVariants.quantityOnHand,
      retailCents: productVariants.retailCents,
      productName: products.name,
      brand: products.brand,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(
      and(
        eq(productVariants.status, "active"),
        eq(products.status, "active"),
      ),
    )
    .orderBy(products.name, productVariants.sizeMl, productVariants.id);

  return rows.map((r) => ({
    id: r.id,
    sku: r.sku,
    quantityOnHand: r.quantityOnHand,
    productName: r.productName,
    retailCents: r.retailCents,
    label: `${r.productName}${r.brand ? ` · ${r.brand}` : ""} — ${r.sku} (${r.sizeMl} ml) · ${r.quantityOnHand} on hand`,
  }));
}

function dbErrorMessage(err: unknown): string {
  const sqlState = postgresSqlState(err);
  if (sqlState?.startsWith("08") || sqlState === "28P01") {
    return "The shop records cannot be reached right now. Try again in a minute.";
  }
  return "Something went wrong. Please try again.";
}
