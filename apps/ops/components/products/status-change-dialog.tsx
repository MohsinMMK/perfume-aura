"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { useToast } from "@astryxdesign/core/Toast";
import type { ActionResult } from "@/lib/action-result";

type Props = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  isArchiving: boolean;
  /** What is archived or brought back, such as "Night Oud". */
  name: string;
  description: string;
  save: () => Promise<ActionResult<unknown>>;
};

/** Confirm step before a perfume or one of its sizes is archived or brought back. */
export function StatusChangeDialog({
  isOpen,
  onOpenChange,
  isArchiving,
  name,
  description,
  save,
}: Props) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveStatus() {
    setPending(true);
    setError(null);
    try {
      const result = await save();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      showToast({ body: isArchiving ? "Archived" : "Back in use" });
      onOpenChange(false);
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Reload to check.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (pending) return;
        if (!open) setError(null);
        onOpenChange(open);
      }}
      title={isArchiving ? `Archive ${name}?` : `Use ${name} again?`}
      description={error ? `${error} ${description}` : description}
      actionLabel={isArchiving ? "Archive" : "Use again"}
      actionVariant={isArchiving ? "destructive" : "primary"}
      isActionLoading={pending}
      onAction={saveStatus}
    />
  );
}
