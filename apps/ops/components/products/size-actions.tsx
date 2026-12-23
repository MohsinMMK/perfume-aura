"use client";

import { useState } from "react";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { FormDialogWindow } from "@/components/astryx/form-dialog";
import { PriceChangeDialog } from "@/components/price-change-dialog";
import { SizeEditForm, SizePriceForm } from "@/components/products/size-forms";
import { StatusChangeDialog } from "@/components/products/status-change-dialog";
import { ReceiveStockForm } from "@/components/stock/receive-stock-form";
import { CorrectBottlesForm } from "@/components/stock/variant-stock-dialogs";
import {
  archiveVariantAction,
  reactivateVariantAction,
  type VariantRow,
} from "@/lib/products";

type OpenDialog = "price" | "add" | "correct" | "edit" | null;

type Props = {
  productName: string;
  isPerfumeActive: boolean;
  size: VariantRow;
  canAdd: boolean;
  canCorrect: boolean;
  canManage: boolean;
};

/** Everything a person may do to one size, in one menu. */
export function SizeActions({
  productName,
  isPerfumeActive,
  size,
  canAdd,
  canCorrect,
  canManage,
}: Props) {
  // The last dialog stays named while it closes, so its title does not blank.
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [priceChange, setPriceChange] = useState<{ change: string; save: () => void } | null>(null);

  const name = `${productName} ${size.sizeMl} ml`;
  const isActive = size.status === "active";
  const canChangeStock = isActive && isPerfumeActive;
  // Prices are left out for staff, and a form must never start from a gap.
  const { costCents, retailCents } = size;
  const priced =
    canManage && costCents !== null && retailCents !== null
      ? { ...size, costCents, retailCents }
      : null;

  const open = (next: OpenDialog) => () => {
    setDialog(next);
    setIsOpen(true);
  };
  const items = [
    ...(priced ? [{ label: "Change price", onClick: open("price") }] : []),
    ...(canAdd && canChangeStock ? [{ label: "Add bottles", onClick: open("add") }] : []),
    ...(canCorrect && canChangeStock
      ? [{ label: "Correct count", onClick: open("correct") }]
      : []),
    ...(priced ? [{ label: "Edit size", onClick: open("edit") }] : []),
    // A size cannot come back before its perfume does.
    ...(priced && (isActive || isPerfumeActive)
      ? [
          {
            label: isActive ? "Archive size" : "Use size again",
            onClick: () => setIsStatusOpen(true),
          },
        ]
      : []),
  ];
  if (items.length === 0) return null;

  const titles = {
    price: "Change price",
    add: "Add bottles",
    correct: "Correct bottles",
    edit: "Edit size",
  } as const;

  return (
    <>
      <MoreMenu label={`Actions for ${name}`} alignment="end" items={items} />
      <PriceChangeDialog
        change={priceChange?.change ?? ""}
        isOpen={isConfirmOpen}
        onOpenChange={setIsConfirmOpen}
        onConfirm={() => priceChange?.save()}
      />
      <FormDialogWindow
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        title={dialog ? titles[dialog] : ""}
        subtitle={name}
        width={480}
      >
        {dialog === "price" && priced ? (
          <SizePriceForm
            size={priced}
            confirmChange={(change, save) => {
              setPriceChange({ change, save });
              setIsConfirmOpen(true);
            }}
          />
        ) : null}
        {dialog === "edit" && priced ? <SizeEditForm size={priced} /> : null}
        {dialog === "add" ? <ReceiveStockForm variantId={size.id} /> : null}
        {dialog === "correct" ? (
          <CorrectBottlesForm
            bottle={{
              variantId: size.id,
              label: name,
              onHand: size.quantityOnHand,
              held: size.qtyReserved,
            }}
          />
        ) : null}
      </FormDialogWindow>
      {priced ? (
        <StatusChangeDialog
          isOpen={isStatusOpen}
          onOpenChange={setIsStatusOpen}
          isArchiving={isActive}
          name={name}
          description={
            isActive
              ? "It can no longer be sold. Its count and history stay."
              : "It can be sold again, in the shop and on invoices."
          }
          save={() =>
            (isActive ? archiveVariantAction : reactivateVariantAction)({
              productId: size.productId,
              variantId: size.id,
              expectedVersion: size.version,
            })
          }
        />
      ) : null}
    </>
  );
}
