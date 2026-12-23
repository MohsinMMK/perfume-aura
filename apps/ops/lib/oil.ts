"use server";

import {
  correctOil,
  OilInventoryError,
  receiveOilLot,
} from "@perfume-aura/db";
import {
  correctOilSchema,
  receiveOilSchema,
  type ReceiveOilInput,
} from "@perfume-aura/validators";
import { actionError, actionOk, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { rupeesToPaise } from "@/lib/money";
import {
  readOilHistory,
  readOilOverview,
  readOilPerfumeOptions,
  readOilPerfumes,
  readOilPurchases,
  type OilFilter,
  type OilHistoryRow,
  type OilOverview,
  type OilPerfumeOption,
  type OilPerfumeRow,
  type OilPurchaseRow,
} from "@/lib/oil-reads";
import { hasOpsCapability } from "@/lib/ops-access";
import type { PaginatedResult } from "@/lib/pagination";
import type { Sort } from "@/lib/table-sort";
import { requireCapability } from "@/lib/session";
import { revalidateStockPages } from "@/lib/stock-revalidation";
import { logError } from "@/lib/log-error";

type PageOptions = { page?: number; pageSize?: number };

export async function getOilOverview(): Promise<OilOverview> {
  await requireCapability("stock.view");
  return readOilOverview();
}

export async function listOilPerfumes(
  options: PageOptions & { filter: OilFilter; q?: string; sort?: Sort<"oil"> },
): Promise<PaginatedResult<OilPerfumeRow>> {
  await requireCapability("stock.view");
  return readOilPerfumes(options);
}

export async function listOilPerfumeOptions(): Promise<OilPerfumeOption[]> {
  await requireCapability("stock.view");
  return readOilPerfumeOptions();
}

export async function listOilPurchases(
  options: PageOptions = {},
): Promise<PaginatedResult<OilPurchaseRow>> {
  const session = await requireCapability("stock.view");
  const { page, pageSize } = options;
  return readOilPurchases({
    page,
    pageSize,
    canViewCost: hasOpsCapability(session.user.role, "stock.view-cost"),
  });
}

export async function listOilHistory(
  options: PageOptions = {},
): Promise<PaginatedResult<OilHistoryRow>> {
  await requireCapability("stock.view");
  return readOilHistory(options);
}

export async function receiveOilAction(
  raw: unknown,
): Promise<ActionResult<{ receivedMl: number }>> {
  let session;
  try {
    session = await requireCapability("stock.receive");
  } catch {
    return actionError("You must be signed in");
  }

  const parsed = receiveOilSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }
  const data: ReceiveOilInput = parsed.data;
  const canViewCost = hasOpsCapability(session.user.role, "stock.view-cost");
  if (data.totalCost !== undefined && !canViewCost) {
    return actionError("Only an owner can record purchase costs");
  }

  let result: Awaited<ReturnType<typeof receiveOilLot>>;
  try {
    result = await receiveOilLot({
      productId: data.productId,
      kgBottles: data.bottles,
      containerMl: data.bottleMl,
      supplierName: data.supplierName,
      supplierReference: data.supplierReference,
      totalCostCents:
        canViewCost && data.totalCost !== undefined
          ? rupeesToPaise(data.totalCost)
          : null,
      receivedDate: data.receivedDate,
      note: data.note?.trim() || null,
      userId: session.user.id,
      idempotencyKey: data.idempotencyKey,
    });
  } catch (error) {
    return oilFailure("receiveOil", error);
  }
  revalidateStockPages();
  return actionOk({ receivedMl: result.receivedQuantityMl });
}

export async function correctOilAction(
  raw: unknown,
): Promise<ActionResult<{ remainingMl: number }>> {
  let session;
  try {
    session = await requireCapability("stock.adjust");
  } catch {
    return actionError("Only an owner can correct oil");
  }

  const parsed = correctOilSchema.safeParse(raw);
  if (!parsed.success) {
    return actionError("Please fix the form errors", zodFieldErrors(parsed.error));
  }

  let result: Awaited<ReturnType<typeof correctOil>>;
  try {
    result = await correctOil({ ...parsed.data, actorUserId: session.user.id });
  } catch (error) {
    return oilFailure("correctOil", error);
  }
  revalidateStockPages();
  return actionOk({ remainingMl: result.remainingMl });
}

function oilFailure(context: string, error: unknown): ActionResult<never> {
  if (error instanceof OilInventoryError) return actionError(error.message);
  logError(`[${context}]`, error);
  return actionError("The oil could not be saved. Try again.");
}
