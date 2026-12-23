"use client";

import { useState } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { VStack } from "@astryxdesign/core/VStack";
import { FormDialog } from "@/components/astryx/form-dialog";
import { AdjustStockForm } from "@/components/stock/adjust-stock-form";
import { DamageStockForm } from "@/components/stock/damage-stock-form";
import { ReceiveStockForm } from "@/components/stock/receive-stock-form";

export type BottleCount = {
  variantId: string;
  /** Perfume and size, such as "Night Oud 50 ml". */
  label: string;
  onHand: number;
  held: number;
};

/** The Correct dialog's content: a new count, or bottles lost to damage. */
export function CorrectBottlesForm({ bottle }: { bottle: BottleCount }) {
  const [reason, setReason] = useState("count");
  const free = bottle.onHand - bottle.held;
  if (free <= 0) {
    return (
      <AdjustStockForm
        variantId={bottle.variantId}
        recordedQuantity={bottle.onHand}
        heldQuantity={bottle.held}
      />
    );
  }
  return (
    <VStack gap={4}>
      <SegmentedControl
        label="What to correct"
        value={reason}
        onChange={setReason}
        layout="fill"
        size="lg"
      >
        <SegmentedControlItem value="count" label="New count" />
        <SegmentedControlItem value="damage" label="Damaged" />
      </SegmentedControl>
      {reason === "damage" ? (
        <DamageStockForm variantId={bottle.variantId} free={free} />
      ) : (
        <AdjustStockForm
          variantId={bottle.variantId}
          recordedQuantity={bottle.onHand}
          heldQuantity={bottle.held}
        />
      )}
    </VStack>
  );
}

/** Add and Correct for one row of the bottle list. */
export function BottleRowActions({
  bottle,
  canAdd,
  canCorrect,
}: {
  bottle: BottleCount;
  canAdd: boolean;
  canCorrect: boolean;
}) {
  return (
    <HStack gap={1} className="md:justify-end pointer-coarse:[&_button]:min-h-11">
      {canAdd ? (
        <FormDialog
          label="Add"
          accessibleLabel={`Add bottles of ${bottle.label}`}
          title="Add bottles"
          subtitle={bottle.label}
          size="sm"
          width={480}
        >
          <ReceiveStockForm variantId={bottle.variantId} />
        </FormDialog>
      ) : null}
      {canCorrect ? (
        <FormDialog
          label="Correct"
          accessibleLabel={`Correct the count of ${bottle.label}`}
          title="Correct bottles"
          subtitle={bottle.label}
          variant="ghost"
          size="sm"
          width={480}
        >
          <CorrectBottlesForm bottle={bottle} />
        </FormDialog>
      ) : null}
    </HStack>
  );
}
