"use client";

import { HStack } from "@astryxdesign/core/HStack";
import { FormDialog } from "@/components/astryx/form-dialog";
import { AdjustSupplyForm } from "@/components/supplies/adjust-supply-form";
import { ReceiveSupplyForm } from "@/components/supplies/receive-supply-form";
import { SupplyDialog } from "@/components/supplies/supply-dialog";
import type { SupplyRow } from "@/lib/production";

type Props = {
  supply: SupplyRow;
  canAdd: boolean;
  canCorrect: boolean;
  canViewCost: boolean;
};

/** Add, Correct and Edit for one row of packaging. */
export function SupplyRowActions({ supply, canAdd, canCorrect, canViewCost }: Props) {
  const isActive = supply.status === "active";
  return (
    <HStack gap={1} className="md:justify-end pointer-coarse:[&_button]:min-h-11">
      {canAdd && isActive ? (
        <FormDialog
          label="Add"
          accessibleLabel={`Add ${supply.name}`}
          title={`Add ${supply.name}`}
          size="sm"
          width={480}
        >
          <ReceiveSupplyForm supply={supply} canViewCost={canViewCost} />
        </FormDialog>
      ) : null}
      {canCorrect && isActive ? (
        <FormDialog
          label="Correct"
          accessibleLabel={`Correct the count of ${supply.name}`}
          title={`Correct ${supply.name}`}
          variant="ghost"
          size="sm"
          width={480}
        >
          <AdjustSupplyForm supply={supply} />
        </FormDialog>
      ) : null}
      {canCorrect ? <SupplyDialog supply={supply} /> : null}
    </HStack>
  );
}

/** The Add form a link such as "What to buy" leads straight to. */
export function AddSupplyOnArrival({
  supply,
  canViewCost,
}: {
  supply: SupplyRow;
  canViewCost: boolean;
}) {
  return (
    <FormDialog
      label={`Add ${supply.name}`}
      title={`Add ${supply.name}`}
      width={480}
      defaultOpen
    >
      <ReceiveSupplyForm supply={supply} canViewCost={canViewCost} />
    </FormDialog>
  );
}
