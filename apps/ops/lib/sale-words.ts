/** Plain words for what a shop can sell of one size, and how to fix a stop. */
type SaleStock = Readonly<{
  productId: string;
  finishedAvailable: number;
  canMake: number;
  limitedBy: "oil" | "base" | "bottle" | "box" | null;
  blocker: string | null;
}>;

export type SaleAvailability = {
  /** The most bottles one sale can hold: ready ones plus ones made now. */
  quantity: number;
  words: string;
  /** Where to put right what stops this size from being made; null when only the owner can. */
  fix: { label: string; href: string } | null;
};

const ranOut = {
  oil: { reason: "no oil left", fix: { label: "Add oil", href: "/stock/oil" } },
  base: { reason: "no base left", fix: { label: "Add base", href: "/stock/supplies" } },
  bottle: { reason: "no empty bottles left", fix: { label: "Add bottles", href: "/stock/supplies" } },
  box: { reason: "no boxes left", fix: { label: "Add boxes", href: "/stock/supplies" } },
} as const;

type Stop = {
  reason: string;
  fix: { label: string; href: string };
  /** Recipes belong to the owner; staff would only be turned away. */
  isSeriesFix?: true;
};

function whyNotMade(item: SaleStock): Stop {
  const { blocker } = item;
  if (!blocker) return ranOut[item.limitedBy ?? "oil"];
  if (blocker === "Not in a series") {
    return {
      reason: "not in a series yet",
      fix: { label: "Choose a series", href: `/products/${item.productId}` },
      isSeriesFix: true,
    };
  }
  if (blocker === "Add the base mixture") {
    return { reason: "no base mixture yet", fix: { label: "Add base", href: "/stock/supplies" } };
  }
  const missingBottle = /^Link a (\d+) ml bottle$/u.exec(blocker);
  if (missingBottle) {
    return {
      reason: `no ${missingBottle[1]} ml bottle linked`,
      fix: { label: "Link a bottle", href: "/series" },
      isSeriesFix: true,
    };
  }
  return { reason: blocker, fix: { label: "Open series", href: "/series" }, isSeriesFix: true };
}

export function saleAvailability(
  item: SaleStock,
  { canEditSeries = true }: { canEditSeries?: boolean } = {},
): SaleAvailability {
  const ready = Math.max(0, item.finishedAvailable);
  const quantity = ready + item.canMake;
  if (item.canMake > 0) {
    return { quantity, words: `${ready} ready · can make ${item.canMake} more`, fix: null };
  }
  const { reason, fix, isSeriesFix } = whyNotMade(item);
  const needsOwner = isSeriesFix === true && !canEditSeries;
  const why = needsOwner ? `${reason}. Ask the owner to fix it` : reason;
  return {
    quantity,
    words: ready > 0 ? `${ready} ready · cannot make more: ${why}` : `Cannot be sold: ${why}`,
    fix: needsOwner ? null : fix,
  };
}
