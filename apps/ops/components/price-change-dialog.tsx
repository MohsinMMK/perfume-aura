"use client";

import { AlertDialog } from "@astryxdesign/core/AlertDialog";

/**
 * Confirm step before a new price is saved. Render it outside the form and
 * before a dialog that holds the form, so focus returns to the form on cancel.
 */
export function PriceChangeDialog({ change, isOpen, onOpenChange, onConfirm }: Readonly<{
  change: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onConfirm: () => void;
}>) {
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title="Change the price?"
      description={change}
      actionLabel="Change price"
      actionVariant="primary"
      onAction={() => {
        onOpenChange(false);
        onConfirm();
      }}
    />
  );
}
