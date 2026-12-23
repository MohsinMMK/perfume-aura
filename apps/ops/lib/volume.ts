import { ML_PER_KG_OIL_BOTTLE } from "@perfume-aura/db/oil-math";

const litres = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-IN");
const oneDecimal = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

/** Oil and base for people: ml below one litre, litres from there up. */
export function formatVolume(ml: number): string {
  if (Math.abs(ml) < 1000) return `${whole.format(ml)} ml`;
  // Truncated toward zero, so a shelf never reads fuller than it is.
  return `${litres.format(Math.trunc(ml / 10) / 100)} L`;
}

/**
 * The same amount counted in 1 kg bottles. Receipts can be part bottles, so
 * this is always worked out from ml, never by adding up `kg_bottles`.
 */
export function formatKgBottles(ml: number): string {
  const bottles = Math.trunc((ml / ML_PER_KG_OIL_BOTTLE) * 10) / 10;
  return `${oneDecimal.format(bottles)} × 1 kg`;
}

/** To the ml, for counting and correcting, where a rounded amount would mislead. */
export function formatExactVolume(ml: number): string {
  // Litres show two decimals, so they are exact only in steps of 10 ml.
  if (Math.abs(ml) < 1000 || ml % 10 === 0) return formatVolume(ml);
  return `${whole.format(ml)} ml (${formatVolume(ml)})`;
}

export type VolumeUnit = "ml" | "l";

/** Whole ml from what a person typed, or null when it is empty or a part ml. */
export function parseVolume(text: string, unit: VolumeUnit): number | null {
  // Digits only: a comma could mean thousands or a decimal, so it is refused.
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(text.trim())) return null;
  const ml = Number(text) * (unit === "l" ? 1000 : 1);
  const rounded = Math.round(ml);
  // 1.005 * 1000 is 1004.9999999999999, so allow for floating point only.
  return Math.abs(ml - rounded) < 1e-6 && Number.isSafeInteger(rounded) ? rounded : null;
}
