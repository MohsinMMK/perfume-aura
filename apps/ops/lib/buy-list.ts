import { formatQty } from "@/lib/money";
import type { LowBottleRow } from "@/lib/bottles";
import type { MaterialAlerts, SupplyKind, SupplyRow } from "@/lib/supplies";
import { formatVolume } from "@/lib/volume";

/** One thing to buy or refill. Amounts are ml for oil and base, else pieces. */
export type BuyRow = {
  key: string;
  name: string;
  detail: string | null;
  free: string;
  reorderAt: string;
  /** How far below the reorder level; "At the level" when exactly on it. */
  short: string;
  action:
    | { kind: "link"; label: string; accessibleLabel: string; href: string }
    | { kind: "bottles"; bottle: LowBottleRow };
};

export type BuyGroup = { title: string; rows: BuyRow[] };

const shortBy = (free: number, reorderAt: number, format: (amount: number) => string) =>
  reorderAt > free ? format(reorderAt - free) : "At the level";

const supplyTitles: Record<SupplyKind, string> = {
  base: "Base",
  bottle: "Empty bottles",
  box: "Boxes",
};

function supplyRow(row: SupplyRow): BuyRow {
  const format = row.kind === "base" ? formatVolume : formatQty;
  const free = row.quantityOnHand - row.reservedQuantity;
  return {
    key: row.id,
    name: row.name,
    // Most packaging is already named by its size.
    detail: row.sizeMl && !row.name.includes(`${row.sizeMl} ml`) ? `${row.sizeMl} ml` : null,
    free: format(free),
    reorderAt: format(row.reorderLevel),
    short: shortBy(free, row.reorderLevel, format),
    action: {
      kind: "link",
      label: "Add",
      accessibleLabel: `Add ${row.name}`,
      href: `/stock/supplies?add=${row.id}`,
    },
  };
}

/** "What to buy" in the order a shop buys: materials first, then ready bottles. */
export function buyGroups(
  alerts: Pick<MaterialAlerts, "oil" | "supplies">,
  bottles: readonly LowBottleRow[],
): BuyGroup[] {
  const oil = alerts.oil.map(
    (row): BuyRow => ({
      key: row.productId,
      name: row.productName,
      detail: row.seriesName,
      free: formatVolume(row.availableMl),
      reorderAt: formatVolume(row.reorderLevelMl),
      short: shortBy(row.availableMl, row.reorderLevelMl, formatVolume),
      action: {
        kind: "link",
        label: "Add oil",
        accessibleLabel: `Add oil for ${row.productName}`,
        href: `/stock/oil?add=${row.productId}`,
      },
    }),
  );
  const ready = bottles.map(
    (row): BuyRow => ({
      key: row.variantId,
      name: row.productName,
      detail: `${row.sizeMl} ml`,
      free: formatQty(row.free),
      reorderAt: formatQty(row.reorderLevel),
      short: shortBy(row.free, row.reorderLevel, formatQty),
      action: { kind: "bottles", bottle: row },
    }),
  );
  return [
    { title: "Oil", rows: oil },
    ...(["base", "bottle", "box"] as const).map((kind) => ({
      title: supplyTitles[kind],
      rows: alerts.supplies.filter((row) => row.kind === kind).map(supplyRow),
    })),
    { title: "Ready bottles low", rows: ready },
  ].filter((group) => group.rows.length > 0);
}
