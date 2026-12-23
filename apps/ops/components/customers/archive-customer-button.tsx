"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import { archiveCustomerAction, restoreCustomerAction } from "@/lib/customers";

export function ArchiveCustomerButton({ customerId }: { customerId: string }) {
  const router = useRouter();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function onArchive() {
    setPending(true);
    let result: Awaited<ReturnType<typeof archiveCustomerAction>>;
    try {
      result = await archiveCustomerAction({ customerId });
    } catch {
      showToast({
        body: "We could not tell if that was saved. Check the customer before trying again.",
        type: "error",
      });
      setPending(false);
      return;
    }
    if (!result.ok) {
      showToast({ body: result.error, type: "error" });
      setPending(false);
      return;
    }
    showToast({ body: "Customer archived" });
    setOpen(false);
    setPending(false);
    router.push("/customers");
    router.refresh();
  }

  return (
    <>
      <Button
        label="Archive"
        variant="ghost"
        onClick={() => setOpen(true)}
      />
      <AlertDialog
        isOpen={open}
        onOpenChange={(nextOpen) => {
          if (pending) return;
          setOpen(nextOpen);
        }}
        title="Archive customer?"
        description="They no longer show when you make a sale. Their invoices and payments stay, and you can use them again later."
        cancelLabel="Cancel"
        actionLabel="Archive customer"
        actionVariant="destructive"
        isActionLoading={pending}
        onAction={onArchive}
      />
    </>
  );
}

export function RestoreCustomerButton({ customerId }: { customerId: string }) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, setPending] = useState(false);

  async function onRestore() {
    setPending(true);
    try {
      const result = await restoreCustomerAction({ customerId });
      showToast(result.ok ? { body: "Customer is in use again" } : { body: result.error, type: "error" });
      if (result.ok) router.refresh();
    } catch {
      showToast({
        body: "We could not tell if that was saved. Reload the page to check.",
        type: "error",
      });
    } finally {
      setPending(false);
    }
  }

  return <Button label="Use again" variant="secondary" isLoading={pending} onClick={onRestore} />;
}
