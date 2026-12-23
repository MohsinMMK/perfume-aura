"use server";

import {
  applyMovement,
  DomainError,
  fillBottlesAhead,
} from "@perfume-aura/db";
import {
  receiveStockSchema,
  adjustStockSchema,
  damageStockSchema,
  type ReceiveStockInput,
  type AdjustStockInput,
  type DamageStockInput,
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
  countLowStock,
  readBottleHistory,
  readBottles,
  readBottleTotals,
  readLowBottles,
  type BottleFilter,
  type BottleHistoryRow,
  type BottleRow,
  type BottleTotals,
  type LowBottleRow,
} from "@/lib/bottles";
import type { PaginatedResult } from "@/lib/pagination";
import type { Sort } from "@/lib/table-sort";
import { logError } from "@/lib/log-error";

export type { BottleHistoryRow, BottleRow, BottleTotals, LowBottleRow } from "@/lib/bottles";

export async function listBottles(filter: {
  q?: string;
  show?: BottleFilter;
  sort?: Sort<"bottles">;
  page?: number;
}): Promise<PaginatedResult<BottleRow>> {
  await requireCapability("stock.view");
  return readBottles(filter);
}

export async function getBottleTotals(): Promise<BottleTotals> {
  await requireCapability("stock.view");
  return readBottleTotals();
}

/** Bottles made by hand or kept in stock that reached their reorder level. */
export async function listLowStock(): Promise<LowBottleRow[]> {
  await requireCapability("stock.view");
  return readLowBottles();
}

export async function listBottleHistory(opts: {
  page?: number;
}): Promise<PaginatedResult<BottleHistoryRow>> {
  const session = await requireCapability("stock.view");
  return readBottleHistory({
    page: opts.page,
    canViewCost: hasOpsCapability(session.user.role, "stock.view-cost"),
  });
}

/** The menu badge: exactly the lines "What to buy" lists. */
export async function getLowStockCount(): Promise<number> {
  await requireCapability("stock.view");
  return countLowStock();
}

function revalidateStockPaths(productId: string) {
  revalidateCommittedStockMutation(
    productId,
    revalidatePath,
    (error, path) => {
      logError(`[stock action] revalidation failed for ${path}`, error);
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

/** Fills bottles here: the oil, base and packaging come off with them. */
export async function fillBottlesAction(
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
  const { idempotencyKey, variantId, quantity, note }: ReceiveStockInput = parsed.data;

  let result: Awaited<ReturnType<typeof fillBottlesAhead>>;
  try {
    result = await fillBottlesAhead({
      variantId,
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
    countedQuantity,
    recordedQuantity,
    note,
  }: AdjustStockInput = parsed.data;

  let result: Awaited<ReturnType<typeof applyMovement>>;
  try {
    result = await applyMovement({
      variantId,
      type: "adjust",
      quantityDelta: countedQuantity - recordedQuantity,
      expectedOnHand: recordedQuantity,
      note,
      userId: session.user.id,
      idempotencyKey,
    });
  } catch (err) {
    return movementError(err);
  }

  revalidateStockPaths(result.productId);
  return actionOk({ quantityAfter: result.quantityAfter });
}

/** Bottles that broke or leaked. They leave the shelf as damaged, not as a count change. */
export async function damageStockAction(
  raw: unknown,
): Promise<ActionResult<{ quantityAfter: number }>> {
  let session;
  try {
    session = await requireCapability("stock.adjust");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = damageStockSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  const { idempotencyKey, variantId, quantity, note }: DamageStockInput = parsed.data;

  let result: Awaited<ReturnType<typeof applyMovement>>;
  try {
    result = await applyMovement({
      variantId,
      type: "damage",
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

function movementError(err: unknown): ActionResult<never> {
  if (err instanceof DomainError) return actionError(err.message);
  logError("[stock action]", err);
  return actionError("The change was not saved. Try again.");
}
