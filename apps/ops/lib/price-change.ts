import { formatInr, rupeesToPaise } from "./money";

/** A number typed in a form. An empty field is NaN, never 0, so the save refuses it. */
export function formNumber(value: FormDataEntryValue | null): number {
  return typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
}

/**
 * Text for the confirm step of a price form, or null when there is nothing to
 * confirm: the price stays the same, or it is not a number and the save refuses it.
 */
export function describePriceChange(input: Readonly<{
  sizeMl: number;
  fromPaise: number;
  toRupees: number;
}>): string | null {
  if (!Number.isFinite(input.toRupees)) return null;
  const toPaise = rupeesToPaise(input.toRupees);
  if (input.fromPaise === toPaise) return null;
  return `${input.sizeMl} ml: ${formatInr(input.fromPaise)} → ${formatInr(toPaise)}. This is the price on the website, in shop sales and on new invoices.`;
}
