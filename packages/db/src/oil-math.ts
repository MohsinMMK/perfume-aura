import { InventoryMathError } from "./inventory-math";

/** Default recipe: a finished perfume is 50% oil by volume. Series override it. */
export const OIL_CONCENTRATION_PERCENT = 50;

/** Locked v1 conversion: one original 1 kg concentrate bottle is 1000 ml. */
export const ML_PER_KG_OIL_BOTTLE = 1000;

function assertPositiveInt(value: number, field: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new InventoryMathError(
      `${field} must be a positive integer`,
      "INVALID_INPUT",
    );
  }
  return value;
}

/**
 * Oil millilitres consumed by selling `quantity` finished bottles of `sizeMl`.
 * 100 ml at 50% → 50 ml. 50 ml → 25 ml. 30 ml → 15 ml.
 * Signature 105 ml is not a whole millilitre at 50%; consume the ceiling so
 * the integer ledger never under-deducts concentrate (105 → 53 ml).
 */
export function oilMlForBottles(
  sizeMl: number,
  quantity: number,
  concentrationPercent: number = OIL_CONCENTRATION_PERCENT,
): number {
  const size = assertPositiveInt(sizeMl, "sizeMl");
  const count = assertPositiveInt(quantity, "quantity");
  const percent = assertPositiveInt(concentrationPercent, "concentrationPercent");
  if (percent > 100) {
    throw new InventoryMathError(
      "concentrationPercent cannot exceed 100",
      "INVALID_INPUT",
    );
  }
  const numerator = size * count * percent;
  return Math.ceil(numerator / 100);
}

/** The most oil one purchase may add: 1,000 litres, far below what int4 holds. */
export const MAX_OIL_RECEIPT_ML = 1_000_000;

/** Received oil millilitres for a number of equal containers. */
export function receiveOilMl(
  containers: number,
  containerMl: number = ML_PER_KG_OIL_BOTTLE,
): number {
  const total =
    assertPositiveInt(containers, "containers") *
    assertPositiveInt(containerMl, "containerMl");
  if (total > MAX_OIL_RECEIPT_ML) {
    throw new InventoryMathError(
      "Add at most 1,000 litres at a time",
      "INVALID_INPUT",
    );
  }
  return total;
}

/**
 * How many bottles of one size this much oil fills, ignoring base and
 * packaging. Exact inverse of `oilMlForBottles`, which rounds oil up:
 * ceil(size·n·p / 100) ≤ oil is the same as size·n·p ≤ 100·oil.
 */
export function bottlesFromOil(
  oilMl: number,
  sizeMl: number,
  concentrationPercent: number,
): number {
  if (!Number.isInteger(oilMl) || oilMl < 0) {
    throw new InventoryMathError(
      "oilMl must be a non-negative integer",
      "INVALID_INPUT",
    );
  }
  const perHundred =
    assertPositiveInt(sizeMl, "sizeMl") *
    assertPositiveInt(concentrationPercent, "concentrationPercent");
  return Math.floor((100 * oilMl) / perHundred);
}

/**
 * Days until this much oil runs out at the pace of a recent period. Null when
 * none was used, because there is no pace to go by.
 */
export function oilDaysLeft(
  oilMl: number,
  usedMl: number,
  periodDays: number,
): number | null {
  if (usedMl <= 0) return null;
  return Math.floor((Math.max(0, oilMl) * periodDays) / usedMl);
}

export function remainingOilAfterDelta(
  remainingMl: number,
  deltaMl: number,
): number {
  if (!Number.isInteger(remainingMl) || !Number.isInteger(deltaMl)) {
    throw new InventoryMathError(
      "remainingMl and deltaMl must be integers",
      "INVALID_INPUT",
    );
  }
  return remainingMl + deltaMl;
}

/**
 * Oil that an owner-side sale may consume. Storefront checkout holds remain
 * unavailable until their own SQL settlement releases or consumes them.
 */
export function availableOilMl(
  remainingMl: number,
  reservedMl: number,
): number {
  if (
    !Number.isInteger(remainingMl) ||
    !Number.isInteger(reservedMl) ||
    remainingMl < 0 ||
    reservedMl < 0
  ) {
    throw new InventoryMathError(
      "remainingMl and reservedMl must be non-negative integers",
      "INVALID_INPUT",
    );
  }
  if (reservedMl > remainingMl) {
    throw new InventoryMathError(
      "reservedMl cannot exceed remainingMl",
      "INVALID_INPUT",
    );
  }
  return remainingMl - reservedMl;
}
