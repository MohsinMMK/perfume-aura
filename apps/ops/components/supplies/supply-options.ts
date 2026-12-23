import { formatQty } from "@/lib/money";
import type { SupplyKind } from "@/lib/supplies";
import { formatVolume } from "@/lib/volume";

export type SupplyOption = {
  id: string;
  kind: SupplyKind;
  name: string;
  sizeMl: number | null;
};

export const supplyKindLabel: Record<SupplyKind, string> = {
  bottle: "Empty bottle",
  box: "Box",
  base: "Base",
};

/** Bottles and boxes count in pieces; the base in litres. */
export function formatSupply(kind: SupplyKind, quantity: number): string {
  return kind === "base" ? formatVolume(quantity) : formatQty(quantity);
}

/** People type base in litres; it is kept in whole ml. */
export function typedSupplyQuantity(kind: SupplyKind, typed: number): number {
  return kind === "base" ? Math.round(typed * 1000) : typed;
}

/** The exact amount as it would be typed, so a correct count can be copied. */
export function exactSupplyQuantity(kind: SupplyKind, quantity: number): string {
  return kind === "base" ? `${quantity / 1000} L` : formatQty(quantity);
}
