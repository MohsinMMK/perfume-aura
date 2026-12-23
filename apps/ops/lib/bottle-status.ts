import { formatQty } from "@/lib/money";
import type { StatusWord } from "@/lib/status-words";

type BottleState = {
  isActive: boolean;
  isLow: boolean;
  quantityOnHand: number;
  /** Null when it could not be worked out. */
  canMake: number | null;
};

/** One status per size: is there anything to sell, and is it running out? */
export function bottleStatus({
  isActive,
  isLow,
  quantityOnHand,
  canMake,
}: BottleState): StatusWord {
  if (!isActive) return { label: "Archived", tone: "neutral" };
  if (isLow) {
    return quantityOnHand > 0
      ? { label: "Low", tone: "warning" }
      : { label: "None left", tone: "error" };
  }
  if (quantityOnHand > 0) return { label: "In stock", tone: "success" };
  // An empty shelf is normal for a perfume filled when it is sold.
  if (canMake === null || canMake > 0) return { label: "Made when sold", tone: "neutral" };
  return { label: "Cannot be made", tone: "warning" };
}

const limitWords = {
  oil: "oil runs out first",
  base: "base runs out first",
  bottle: "empty bottles run out first",
  box: "boxes run out first",
} as const;

/** Why no more can be made: a missing link, or what runs out first. */
export function canMakeReason(capacity: {
  blocker: string | null;
  canMake: number;
  limitedBy: keyof typeof limitWords | null;
}): string | null {
  if (capacity.blocker) return capacity.blocker;
  if (!capacity.limitedBy) return null;
  const words = limitWords[capacity.limitedBy];
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
}

/** "+12" or "-3": a change always shows its direction. */
export function signedQty(quantity: number): string {
  return `${quantity > 0 ? "+" : ""}${formatQty(quantity)}`;
}
