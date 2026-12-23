import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { DomainError } from "./domain-errors";
import {
  availableOilMl,
  ML_PER_KG_OIL_BOTTLE,
  oilMlForBottles,
  receiveOilMl,
  remainingOilAfterDelta,
} from "./oil-math";
import { recordOpsAuditInTransaction, type AuditActor } from "./ops-audit-log";
import { oilLots, oilMovements, products } from "./schema";
import {
  isUniqueViolation,
  runDomainTransaction,
  type DbTransaction,
} from "./transactions";

export type OilMovementType = "receive" | "sale" | "adjust";

export type ReceiveOilLotInput = {
  productId: string;
  /** Equal containers of `containerMl` each, 1 kg (1000 ml) unless given. */
  kgBottles: number;
  containerMl?: number;
  supplierName?: string | null;
  supplierReference?: string | null;
  totalCostCents?: number | null;
  receivedDate?: string | null;
  note?: string | null;
  userId?: string | null;
  idempotencyKey?: string;
};

export type ReceiveOilLotResult = {
  lotId: string;
  productId: string;
  receivedQuantityMl: number;
  remainingQuantityMl: number;
  idempotent: boolean;
};

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}

export type OilDemand = {
  productId: string;
  oilMl: number;
};

export type ConsumeOilInput = {
  demands: readonly OilDemand[];
  refType: "invoice" | "commerce_order" | "bottle_fill";
  refId: string;
  userId?: string | null;
  idempotencyPrefix: string;
};

export type ConsumeOilResult = {
  consumedMl: number;
  lotIds: string[];
  idempotent: boolean;
};

export class OilInventoryError extends DomainError {
  constructor(
    code: "INVALID_INPUT" | "NOT_FOUND" | "INVALID_STATE" | "INSUFFICIENT_OIL" | "STALE_WRITE" | "CONFLICT" | "IDEMPOTENCY_CONFLICT",
    message: string,
    options?: ErrorOptions,
  ) {
    super(code, message, options);
    this.name = "OilInventoryError";
  }
}

async function lockProduct(
  tx: DbTransaction,
  productId: string,
): Promise<{ id: string; name: string; status: "active" | "archived" }> {
  const [product] = await tx
    .select({
      id: products.id,
      name: products.name,
      status: products.status,
    })
    .from(products)
    .where(eq(products.id, productId))
    .for("update")
    .limit(1);
  if (!product) {
    throw new OilInventoryError("NOT_FOUND", "Perfume not found");
  }
  return product;
}

export async function receiveOilLotInTransaction(
  tx: DbTransaction,
  input: ReceiveOilLotInput,
): Promise<ReceiveOilLotResult> {
  let receivedQuantityMl: number;
  try {
    receivedQuantityMl = receiveOilMl(input.kgBottles, input.containerMl);
  } catch (error) {
    throw new OilInventoryError(
      "INVALID_INPUT",
      error instanceof Error ? error.message : "Invalid oil receive",
    );
  }

  if (input.idempotencyKey) {
    const [existing] = await tx
      .select({
        lotId: oilMovements.lotId,
        productId: oilMovements.productId,
        quantityDeltaMl: oilMovements.quantityDeltaMl,
        quantityAfterMl: oilMovements.quantityAfterMl,
      })
      .from(oilMovements)
      .where(eq(oilMovements.idempotencyKey, input.idempotencyKey))
      .limit(1);
    if (existing) {
      const [existingLot] = await tx
        .select({
          supplierName: oilLots.supplierName,
          supplierReference: oilLots.supplierReference,
          totalCostCents: oilLots.totalCostCents,
          receivedDate: oilLots.receivedDate,
          note: oilLots.note,
        })
        .from(oilLots)
        .where(eq(oilLots.id, existing.lotId))
        .limit(1);
      if (
        existing.productId !== input.productId ||
        existing.quantityDeltaMl !== receivedQuantityMl ||
        !existingLot ||
        existingLot.supplierName !== emptyToNull(input.supplierName) ||
        existingLot.supplierReference !== emptyToNull(input.supplierReference) ||
        existingLot.totalCostCents !== (input.totalCostCents ?? null) ||
        existingLot.receivedDate !== emptyToNull(input.receivedDate) ||
        existingLot.note !== emptyToNull(input.note)
      ) {
        throw new OilInventoryError(
          "IDEMPOTENCY_CONFLICT",
          "The first try was already saved, with other details. Reload the page to check.",
        );
      }
      return {
        lotId: existing.lotId,
        productId: existing.productId,
        receivedQuantityMl,
        remainingQuantityMl: existing.quantityAfterMl,
        idempotent: true,
      };
    }
  }

  const product = await lockProduct(tx, input.productId);
  if (product.status !== "active") {
    throw new OilInventoryError("INVALID_STATE", "This perfume is not in use any more. Reload the page and choose another.");
  }

  const [lot] = await tx
    .insert(oilLots)
    .values({
      productId: input.productId,
      receivedQuantityMl,
      remainingQuantityMl: receivedQuantityMl,
      // The column needs a whole number above zero, so a part bottle rounds up.
      // Nothing reads it back: 1 kg bottles are always ml / 1000.
      kgBottles: Math.ceil(receivedQuantityMl / ML_PER_KG_OIL_BOTTLE),
      supplierName: emptyToNull(input.supplierName),
      supplierReference: emptyToNull(input.supplierReference),
      totalCostCents: input.totalCostCents ?? null,
      receivedDate: emptyToNull(input.receivedDate),
      note: emptyToNull(input.note),
      createdBy: input.userId ?? null,
    })
    .returning({ id: oilLots.id });
  if (!lot) {
    throw new OilInventoryError("CONFLICT", "Failed to create oil lot");
  }

  await tx.insert(oilMovements).values({
    lotId: lot.id,
    productId: input.productId,
    type: "receive",
    quantityDeltaMl: receivedQuantityMl,
    quantityAfterMl: receivedQuantityMl,
    note: input.note?.trim() || `Added ${receivedQuantityMl} ml`,
    idempotencyKey: input.idempotencyKey ?? null,
    createdBy: input.userId ?? null,
  });

  return {
    lotId: lot.id,
    productId: input.productId,
    receivedQuantityMl,
    remainingQuantityMl: receivedQuantityMl,
    idempotent: false,
  };
}

export async function receiveOilLot(
  input: ReceiveOilLotInput,
): Promise<ReceiveOilLotResult> {
  try {
    return await runDomainTransaction((tx) =>
      receiveOilLotInTransaction(tx, input),
    );
  } catch (error) {
    if (error instanceof OilInventoryError) throw error;
    if (isUniqueViolation(error) && input.idempotencyKey) {
      throw new OilInventoryError(
        "IDEMPOTENCY_CONFLICT",
        "This is already being saved. Reload the page to check.",
        { cause: error },
      );
    }
    throw error;
  }
}

function mergeDemands(demands: readonly OilDemand[]): Map<string, number> {
  const merged = new Map<string, number>();
  for (const demand of demands) {
    if (!Number.isInteger(demand.oilMl) || demand.oilMl <= 0) {
      throw new OilInventoryError("INVALID_INPUT", "Oil demand must be a positive integer");
    }
    merged.set(demand.productId, (merged.get(demand.productId) ?? 0) + demand.oilMl);
  }
  return merged;
}

export async function consumeOilInTransaction(
  tx: DbTransaction,
  input: ConsumeOilInput,
): Promise<ConsumeOilResult> {
  const merged = mergeDemands(input.demands);
  if (merged.size === 0) {
    throw new OilInventoryError("INVALID_INPUT", "Oil demand is required");
  }

  const productIds = [...merged.keys()].sort();
  const lockedProducts = await tx
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(inArray(products.id, productIds))
    .orderBy(asc(products.id))
    .for("update");
  if (lockedProducts.length !== productIds.length) {
    throw new OilInventoryError("NOT_FOUND", "One of these perfumes was not found. Reload the page.");
  }

  const prefix = `${input.idempotencyPrefix}:`;
  const existing = await tx
    .select({
      lotId: oilMovements.lotId,
      quantityDeltaMl: oilMovements.quantityDeltaMl,
      idempotencyKey: oilMovements.idempotencyKey,
    })
    .from(oilMovements)
    .where(
      and(
        eq(oilMovements.refType, input.refType),
        eq(oilMovements.refId, input.refId),
        eq(oilMovements.type, "sale"),
      ),
    );

  const existingForSale = existing.filter((row) =>
    row.idempotencyKey?.startsWith(prefix),
  );
  if (existingForSale.length > 0) {
    return {
      consumedMl: existingForSale.reduce(
        (total, row) => total + Math.abs(row.quantityDeltaMl),
        0,
      ),
      lotIds: existingForSale.map((row) => row.lotId),
      idempotent: true,
    };
  }

  const lots = await tx
    .select({
      id: oilLots.id,
      productId: oilLots.productId,
      remainingQuantityMl: oilLots.remainingQuantityMl,
      reservedQuantityMl: oilLots.reservedQuantityMl,
      version: oilLots.version,
      createdAt: oilLots.createdAt,
    })
    .from(oilLots)
    .where(
      and(
        inArray(oilLots.productId, productIds),
        gt(oilLots.remainingQuantityMl, oilLots.reservedQuantityMl),
      ),
    )
    .orderBy(asc(oilLots.createdAt), asc(oilLots.id))
    .for("update");

  const lotsByProduct = new Map<string, typeof lots>();
  for (const lot of lots) {
    const bucket = lotsByProduct.get(lot.productId) ?? [];
    bucket.push(lot);
    lotsByProduct.set(lot.productId, bucket);
  }

  const allocations: Array<{
    lot: (typeof lots)[number];
    takeMl: number;
    afterMl: number;
  }> = [];

  for (const productId of productIds) {
    let remainingNeed = merged.get(productId) ?? 0;
    const availableLots = lotsByProduct.get(productId) ?? [];
    const availableMl = availableLots.reduce(
      (total, lot) =>
        total + availableOilMl(lot.remainingQuantityMl, lot.reservedQuantityMl),
      0,
    );
    if (availableMl < remainingNeed) {
      const productName =
        lockedProducts.find((product) => product.id === productId)?.name ??
        productId;
      throw new OilInventoryError(
        "INSUFFICIENT_OIL",
        `Not enough oil for ${productName}: ${availableMl} ml free, ${remainingNeed} ml needed`,
      );
    }
    for (const lot of availableLots) {
      if (remainingNeed === 0) break;
      const takeMl = Math.min(
        availableOilMl(lot.remainingQuantityMl, lot.reservedQuantityMl),
        remainingNeed,
      );
      allocations.push({
        lot,
        takeMl,
        afterMl: remainingOilAfterDelta(lot.remainingQuantityMl, -takeMl),
      });
      remainingNeed -= takeMl;
    }
  }

  const lotIds: string[] = [];
  let consumedMl = 0;
  for (const allocation of allocations) {
    await tx.insert(oilMovements).values({
      lotId: allocation.lot.id,
      productId: allocation.lot.productId,
      type: "sale",
      quantityDeltaMl: -allocation.takeMl,
      quantityAfterMl: allocation.afterMl,
      refType: input.refType,
      refId: input.refId,
      note: `Sale oil ${input.refType} ${input.refId.slice(0, 8)}`,
      idempotencyKey: `${input.idempotencyPrefix}:${allocation.lot.id}`,
      createdBy: input.userId ?? null,
    });
    const updated = await tx
      .update(oilLots)
      .set({
        remainingQuantityMl: allocation.afterMl,
        version: allocation.lot.version + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(oilLots.id, allocation.lot.id),
          eq(oilLots.version, allocation.lot.version),
        ),
      )
      .returning({ id: oilLots.id });
    if (updated.length !== 1) {
      throw new OilInventoryError("CONFLICT", "Concurrent oil update");
    }
    lotIds.push(allocation.lot.id);
    consumedMl += allocation.takeMl;
  }

  return { consumedMl, lotIds, idempotent: false };
}

export function oilDemandForVariant(input: {
  productId: string;
  sizeMl: number;
  quantity: number;
  concentrationPercent?: number;
}): OilDemand {
  try {
    return {
      productId: input.productId,
      oilMl: oilMlForBottles(
        input.sizeMl,
        input.quantity,
        input.concentrationPercent,
      ),
    };
  } catch (error) {
    throw new OilInventoryError(
      "INVALID_INPUT",
      error instanceof Error ? error.message : "Invalid oil demand",
    );
  }
}

/** Why oil on the shelf no longer matches the record. */
export type OilCorrectionKind = "count" | "spill" | "test";

export type CorrectOilInput = AuditActor & {
  productId: string;
  kind: OilCorrectionKind;
  /** `count`: what is there now. `spill` and `test`: what was taken away. */
  amountMl: number;
  /** The amount the person was looking at; a count needs it. */
  recordedMl?: number;
  note?: string | null;
  /** One per opened form; identifies the whole correction. */
  idempotencyKey: string;
};

export type CorrectOilResult = {
  /** Signed change over every purchase it touched. */
  deltaMl: number;
  remainingMl: number;
  idempotent: boolean;
};

const wholeMl = new Intl.NumberFormat("en-IN");
const ml = (value: number) => `${wholeMl.format(value)} ml`;

function correctionNote(input: CorrectOilInput): string {
  const reason = {
    count: `Counted ${ml(input.amountMl)}, record said ${ml(input.recordedMl ?? 0)}`,
    spill: `Spilled or wasted ${ml(input.amountMl)}`,
    test: `Used ${ml(input.amountMl)} for testing`,
  }[input.kind];
  const note = emptyToNull(input.note);
  return note ? `${reason}. ${note}` : reason;
}

function assertCorrection(input: CorrectOilInput): void {
  const isCount = input.kind === "count";
  if (!Number.isInteger(input.amountMl) || input.amountMl < (isCount ? 0 : 1)) {
    throw new OilInventoryError("INVALID_INPUT", "Enter the oil in whole ml");
  }
  if (isCount && !Number.isInteger(input.recordedMl)) {
    throw new OilInventoryError(
      "INVALID_INPUT",
      "Send the amount shown when the oil was counted",
    );
  }
  if (!input.idempotencyKey.trim()) {
    throw new OilInventoryError("INVALID_INPUT", "Idempotency key is required");
  }
}

type CorrectableLot = {
  id: string;
  receivedQuantityMl: number;
  remainingQuantityMl: number;
  reservedQuantityMl: number;
  version: number;
};

/** The signed change a correction asks for, refused when the shelf cannot take it. */
function correctionDelta(
  input: CorrectOilInput,
  lots: readonly CorrectableLot[],
): number {
  const sum = (pick: (lot: CorrectableLot) => number) =>
    lots.reduce((total, lot) => total + pick(lot), 0);
  const remainingMl = sum((lot) => lot.remainingQuantityMl);
  const heldMl = sum((lot) => lot.reservedQuantityMl);
  const receivedMl = sum((lot) => lot.receivedQuantityMl);

  if (input.kind === "count" && input.recordedMl !== remainingMl) {
    throw new OilInventoryError(
      "STALE_WRITE",
      `The oil changed while you were counting: it is now ${ml(remainingMl)}. Check the shelf and enter the count again.`,
    );
  }
  const deltaMl =
    input.kind === "count" ? input.amountMl - remainingMl : -input.amountMl;
  if (deltaMl === 0) {
    throw new OilInventoryError(
      "INVALID_INPUT",
      `The record already says ${ml(remainingMl)}. Nothing to change.`,
    );
  }
  if (remainingMl + deltaMl < heldMl) {
    throw new OilInventoryError(
      "INSUFFICIENT_OIL",
      heldMl > 0
        ? `${ml(heldMl)} is held for website checkouts, so at most ${ml(remainingMl - heldMl)} can be taken off now`
        : `Only ${ml(remainingMl)} is left, so ${ml(input.amountMl)} cannot be taken off`,
    );
  }
  if (remainingMl + deltaMl > receivedMl) {
    throw new OilInventoryError(
      "INVALID_STATE",
      `Only ${ml(receivedMl)} was ever added for this perfume. Add the extra ${ml(remainingMl + deltaMl - receivedMl)} as new oil.`,
    );
  }
  return deltaMl;
}

/**
 * Spreads a change over lots given oldest first. Oil leaves the oldest lot
 * first, as sales do; oil found again goes back to the newest lot that has
 * room, because that is the one sales reached last.
 */
function spreadCorrection(
  lots: readonly CorrectableLot[],
  deltaMl: number,
): Array<{ lot: CorrectableLot; deltaMl: number }> {
  const changes: Array<{ lot: CorrectableLot; deltaMl: number }> = [];
  let need = Math.abs(deltaMl);
  for (const lot of deltaMl < 0 ? lots : [...lots].reverse()) {
    if (need === 0) break;
    const room =
      deltaMl < 0
        ? availableOilMl(lot.remainingQuantityMl, lot.reservedQuantityMl)
        : lot.receivedQuantityMl - lot.remainingQuantityMl;
    const part = Math.min(room, need);
    if (part === 0) continue;
    changes.push({ lot, deltaMl: deltaMl < 0 ? -part : part });
    need -= part;
  }
  return changes;
}

/**
 * Corrects a perfume's oil by hand. One movement per lot it touches, all
 * sharing `ref_id` = the request key, which is also how a retry is recognised.
 * Locks the product, then its lots oldest first, like every other oil writer.
 */
export async function correctOilInTransaction(
  tx: DbTransaction,
  input: CorrectOilInput,
): Promise<CorrectOilResult> {
  assertCorrection(input);
  const refType = `oil_${input.kind}`;
  const note = correctionNote(input);
  await lockProduct(tx, input.productId);

  // Checked before the recorded amount: after a success that no longer
  // matches, and a retry must still get its answer.
  const existing = await tx
    .select({
      productId: oilMovements.productId,
      refType: oilMovements.refType,
      note: oilMovements.note,
      quantityDeltaMl: oilMovements.quantityDeltaMl,
    })
    .from(oilMovements)
    .where(
      and(
        inArray(oilMovements.refType, ["oil_count", "oil_spill", "oil_test"]),
        eq(oilMovements.refId, input.idempotencyKey),
      ),
    );

  const lots = await tx
    .select({
      id: oilLots.id,
      receivedQuantityMl: oilLots.receivedQuantityMl,
      remainingQuantityMl: oilLots.remainingQuantityMl,
      reservedQuantityMl: oilLots.reservedQuantityMl,
      version: oilLots.version,
    })
    .from(oilLots)
    .where(eq(oilLots.productId, input.productId))
    .orderBy(asc(oilLots.createdAt), asc(oilLots.id))
    .for("update");
  const remainingMl = lots.reduce((total, lot) => total + lot.remainingQuantityMl, 0);

  if (existing.length > 0) {
    // The note spells out the kind and every amount sent, so it tells two
    // different requests apart even when they change the oil equally.
    const isSame = existing.every(
      (row) =>
        row.productId === input.productId &&
        row.refType === refType &&
        row.note === note,
    );
    if (!isSame) {
      throw new OilInventoryError(
        "IDEMPOTENCY_CONFLICT",
        "The first try was already saved, with other details. Reload the page to check.",
      );
    }
    return {
      deltaMl: existing.reduce((total, row) => total + row.quantityDeltaMl, 0),
      remainingMl,
      idempotent: true,
    };
  }

  const deltaMl = correctionDelta(input, lots);
  const changes = spreadCorrection(lots, deltaMl);
  for (const change of changes) {
    const afterMl = remainingOilAfterDelta(
      change.lot.remainingQuantityMl,
      change.deltaMl,
    );
    await tx.insert(oilMovements).values({
      lotId: change.lot.id,
      productId: input.productId,
      type: "adjust",
      quantityDeltaMl: change.deltaMl,
      quantityAfterMl: afterMl,
      refType,
      refId: input.idempotencyKey,
      note,
      idempotencyKey: `oil-correct:${input.idempotencyKey}:${change.lot.id}`,
      createdBy: input.actorUserId,
    });
    await tx
      .update(oilLots)
      .set({
        remainingQuantityMl: afterMl,
        version: change.lot.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(oilLots.id, change.lot.id));
  }
  await recordOpsAuditInTransaction(tx, {
    actorUserId: input.actorUserId,
    action: "stock.oil.corrected",
    targetType: "product",
    targetId: input.productId,
    metadata: {
      reason: input.kind,
      from_ml: remainingMl,
      to_ml: remainingMl + deltaMl,
      purchases_changed: changes.length,
    },
  });
  return { deltaMl, remainingMl: remainingMl + deltaMl, idempotent: false };
}

export async function correctOil(input: CorrectOilInput): Promise<CorrectOilResult> {
  return runDomainTransaction((tx) => correctOilInTransaction(tx, input));
}
