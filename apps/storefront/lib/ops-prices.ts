/**
 * Listing prices as the owner last saved them in Ops. Loaded only while
 * STOREFRONT_OPS_PRICES is on. Pages never fail or wait long for this: a
 * database problem means the last prices read, then "Price pending".
 */
import { resolveRuntimeDatabaseTlsOptions } from "@perfume-aura/db";
import { listingVariantId } from "@perfume-aura/db/catalog-identity";
import { Pool } from "pg";
import type { StorefrontProduct } from "./catalog";
import { isPreviewCatalogEnabled } from "./catalog-policy";
import { listingWorkbookProducts } from "./listing-workbook-data";

/** Paise by listing variant ID, such as `main_list:1:30`. */
export type OpsPrices = ReadonlyMap<string, number>;

const answerTimeoutMs = 2_000;
const retryPauseMs = 10_000;
const noPrices: OpsPrices = new Map();

const listedSizes = listingWorkbookProducts.flatMap((product) =>
  product.variants.map((variant) => ({
    listingId: variant.id,
    databaseId: listingVariantId(product.sourceKey, variant.sizeMl),
    sizeMl: variant.sizeMl,
  })),
);
const listingIdByDatabaseId = new Map(
  listedSizes.map((size) => [size.databaseId, size.listingId]),
);

let pricePool: Pool | undefined;

function getPricePool(): Pool {
  if (pricePool) return pricePool;
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  // Separate from the shared pool, which has no connect timeout, so a stuck
  // price read cannot hold connections that checkout needs. The timeouts are
  // client-side because PgBouncer refuses statement_timeout at connect.
  pricePool = new Pool({
    connectionString,
    max: 2,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: answerTimeoutMs,
    query_timeout: answerTimeoutMs,
    allowExitOnIdle: true,
    application_name: "perfume-aura-storefront-prices",
    ...resolveRuntimeDatabaseTlsOptions(connectionString),
  });
  // An idle connection that drops would otherwise crash the process.
  pricePool.on("error", () => undefined);
  return pricePool;
}

async function queryOpsPrices(): Promise<OpsPrices> {
  // The size must still match: Ops can change the size of a variant, and its
  // price must then not appear under the old one.
  const { rows } = await getPricePool().query<{ id: string; amount_minor: number }>(
    `
      SELECT variant.id, price.amount_minor
      FROM unnest($1::uuid[], $2::integer[]) AS listed(id, size_ml)
      INNER JOIN public.product_variants AS variant
        ON variant.id = listed.id AND variant.size_ml = listed.size_ml
      INNER JOIN public.products AS product ON product.id = variant.product_id
      INNER JOIN public.variant_prices AS price ON price.variant_id = variant.id
      WHERE product.status = 'active'
        AND variant.status = 'active'
        AND price.active
        AND price.currency = 'INR'
        AND price.approved_at IS NOT NULL
        AND price.approval_reference IS NOT NULL
        AND price.amount_minor > 0
    `,
    [
      listedSizes.map((size) => size.databaseId),
      listedSizes.map((size) => size.sizeMl),
    ],
  );
  return new Map(
    rows.flatMap((row) => {
      const listingId = listingIdByDatabaseId.get(row.id);
      return listingId ? [[listingId, row.amount_minor] as const] : [];
    }),
  );
}

function withDeadline<Value>(work: Promise<Value>, timeoutMs: number): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Price read took too long");
      error.name = "TimeoutError";
      reject(error);
    }, timeoutMs);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/** Name and code only: database messages can carry the host, port and role. */
function safeErrorDetails(error: unknown): Readonly<Record<string, string>> {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return {
    name: error instanceof Error ? error.name : "UnknownError",
    ...(typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? { code } : {}),
  };
}

export function createOpsPriceReader({
  read,
  log = (message, details) => console.error(message, details),
  now = Date.now,
  timeoutMs = answerTimeoutMs,
}: Readonly<{
  read: () => Promise<OpsPrices>;
  log?: (message: string, details: Readonly<Record<string, string>>) => void;
  now?: () => number;
  timeoutMs?: number;
}>): () => Promise<OpsPrices> {
  let lastGood = noPrices;
  let lastGoodOrder = 0;
  let readsStarted = 0;
  let isFailing = false;
  let retryAt = 0;
  let isEmptyReported = false;

  return async () => {
    const isRetry = isFailing;
    if (isRetry) {
      if (now() < retryAt) return lastGood;
      // One request tries again; the others keep using the last prices.
      retryAt = now() + timeoutMs + retryPauseMs;
    }
    readsStarted += 1;
    const order = readsStarted;
    try {
      const prices = await withDeadline(read(), timeoutMs);
      isFailing = false;
      if (order > lastGoodOrder) {
        lastGood = prices;
        lastGoodOrder = order;
      }
      if (prices.size > 0) {
        isEmptyReported = false;
      } else if (!isEmptyReported) {
        isEmptyReported = true;
        log("[storefront prices] no listed size has a price in Ops; showing Price pending", {});
      }
      return prices;
    } catch (error) {
      if (isRetry || !isFailing) {
        log("[storefront prices] read failed; using the last prices read, if any", safeErrorDetails(error));
      }
      isFailing = true;
      retryAt = now() + retryPauseMs;
      return lastGood;
    }
  };
}

const readOpsPrices = createOpsPriceReader({ read: queryOpsPrices });

/** Replaces every file price. A size without an Ops price gets none. */
export function applyOpsPrices(
  products: readonly StorefrontProduct[],
  prices: OpsPrices,
  isPreviewCatalog = isPreviewCatalogEnabled(),
): readonly StorefrontProduct[] {
  return products.map((product) => ({
    ...product,
    variants: product.variants.map((variant) => {
      const amountMinor = prices.get(variant.id);
      return {
        ...variant,
        price: amountMinor === undefined ? null : { currency: "INR", amountMinor },
        purchasable: isPreviewCatalog && amountMinor !== undefined,
      };
    }),
  }));
}

export async function withOpsPrices(
  products: readonly StorefrontProduct[],
): Promise<readonly StorefrontProduct[]> {
  return applyOpsPrices(products, await readOpsPrices());
}
