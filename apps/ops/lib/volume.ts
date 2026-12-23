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
