import { revalidatePath } from "next/cache";
import { logError } from "@/lib/log-error";

export type PathRevalidator = (path: string, type?: "layout" | "page") => void;
export type RevalidationFailureHandler = (
  error: unknown,
  path: string,
) => void;

/** Every page that shows bottles, oil or packaging, whatever changed them. */
const STOCK_PATHS = [
  "/stock",
  "/stock/oil",
  "/stock/supplies",
  "/stock/low",
  "/sales/new",
  "/dashboard",
  "/products",
  "/reports",
  "/finance",
] as const;

/**
 * Cache invalidation happens only after the stock transaction commits.
 *
 * A cache failure must never turn a committed ledger movement into an action
 * failure. Attempt every global and targeted path independently so one failed
 * invalidation cannot prevent the others.
 */
function revalidateEach(
  paths: ReadonlyArray<readonly [path: string, type?: "layout" | "page"]>,
  revalidate: PathRevalidator,
  onFailure: RevalidationFailureHandler,
): void {
  for (const [path, type] of paths) {
    try {
      if (type) revalidate(path, type);
      else revalidate(path);
    } catch (error) {
      onFailure(error, path);
    }
  }
}

export function revalidateCommittedStockMutation(
  productId: string,
  revalidate: PathRevalidator,
  onFailure: RevalidationFailureHandler,
): void {
  revalidateEach(
    [
      ...STOCK_PATHS.map((path) => [path] as const),
      [`/products/${productId}`],
      // The menu's "What to buy" count lives in the shared layout.
      ["/(dashboard)", "layout"],
    ],
    revalidate,
    onFailure,
  );
}

/**
 * Call once, after the change is committed, from any action that moves
 * bottles, oil or packaging. Covers every perfume page and the menu count, so
 * it needs no ids, and it never throws.
 */
export function revalidateStockPages(
  revalidate: PathRevalidator = revalidatePath,
): void {
  revalidateEach(
    [
      ...STOCK_PATHS.map((path) => [path] as const),
      // Pattern paths must carry the route group.
      ["/(dashboard)/products/[id]", "page"],
      ["/(dashboard)", "layout"],
    ],
    revalidate,
    (error, path) => {
      logError(`[stock] revalidation failed for ${path}`, error);
    },
  );
}
