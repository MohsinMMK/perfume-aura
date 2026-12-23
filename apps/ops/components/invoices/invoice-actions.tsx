"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import {
  fulfillInvoiceAction,
  issueInvoiceAction,
  removeInvoiceLineAction,
  voidInvoiceAction,
} from "@/lib/invoices";

type ConfirmButtonProps = {
  label: string;
  accessibleLabel?: string;
  variant: "primary" | "secondary" | "ghost";
  size?: "sm" | "md";
  title: string;
  description: string;
  actionLabel: string;
  cancelLabel?: string;
  isDestructive?: boolean;
  doneMessage: string;
  run: () => Promise<{ ok: boolean; error?: string }>;
};

/** A button that says what will happen before it happens. */
function ConfirmButton({
  label,
  accessibleLabel,
  variant,
  size,
  title,
  description,
  actionLabel,
  cancelLabel,
  isDestructive = false,
  doneMessage,
  run,
}: ConfirmButtonProps) {
  const router = useRouter();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function execute() {
    if (pending) return;
    setPending(true);
    try {
      const result = await run();
      if (result.ok) {
        showToast({ body: doneMessage });
        setOpen(false);
      } else {
        showToast({ body: result.error ?? "That did not work", type: "error" });
      }
    } catch {
      showToast({
        body: "We could not tell if that was saved. Check this invoice before trying again.",
        type: "error",
      });
    }
    setPending(false);
    router.refresh();
  }

  return (
    <>
      <Button
        type="button"
        label={label}
        aria-label={accessibleLabel}
        variant={variant}
        size={size}
        onClick={() => setOpen(true)}
      />
      <AlertDialog
        isOpen={open}
        onOpenChange={(next) => {
          if (!pending) setOpen(next);
        }}
        title={title}
        description={description}
        actionLabel={actionLabel}
        cancelLabel={cancelLabel}
        actionVariant={isDestructive ? "destructive" : "primary"}
        isActionLoading={pending}
        onAction={execute}
      />
    </>
  );
}

export function IssueInvoiceButton({ invoiceId }: { invoiceId: string }) {
  return (
    <ConfirmButton
      label="Issue invoice"
      variant="primary"
      title="Issue this invoice?"
      description="It gets its number, and its items can no longer be changed."
      actionLabel="Issue invoice"
      doneMessage="Invoice issued"
      run={() => issueInvoiceAction({ invoiceId })}
    />
  );
}

export function HandOverButton({
  invoiceId,
  bottles,
  isPrimary,
}: {
  invoiceId: string;
  bottles: number;
  isPrimary: boolean;
}) {
  const count = `${bottles} ${bottles === 1 ? "bottle" : "bottles"}`;
  return (
    <ConfirmButton
      label="Hand over bottles"
      variant={isPrimary ? "primary" : "secondary"}
      title={`Hand over ${count}?`}
      description={`${count} will be taken off your stock. Any that are not ready are made now from oil, base and packaging.`}
      actionLabel="Hand over"
      doneMessage="Bottles handed over"
      run={() => fulfillInvoiceAction({ invoiceId })}
    />
  );
}

export function CancelInvoiceButton({ invoiceId }: { invoiceId: string }) {
  return (
    <ConfirmButton
      label="Cancel invoice"
      variant="ghost"
      title="Cancel this invoice?"
      description="It stays in your list as cancelled, and can never be paid, handed over or opened again."
      actionLabel="Cancel invoice"
      cancelLabel="Keep it"
      isDestructive
      doneMessage="Invoice cancelled"
      run={() => voidInvoiceAction({ invoiceId })}
    />
  );
}

export function RemoveLineButton({
  invoiceId,
  lineId,
  description,
}: {
  invoiceId: string;
  lineId: string;
  description: string;
}) {
  return (
    <ConfirmButton
      label="Remove"
      accessibleLabel={`Remove ${description}`}
      size="sm"
      variant="ghost"
      title="Remove this item?"
      description={`${description} comes off the draft and the total goes down.`}
      actionLabel="Remove item"
      isDestructive
      doneMessage="Item removed"
      run={() => removeInvoiceLineAction({ invoiceId, lineId })}
    />
  );
}
