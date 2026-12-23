"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import { deactivateStaffAction } from "@/lib/staff-operations";

export function DeactivateStaffButton({
  staffUserId,
}: {
  staffUserId: string;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deactivate() {
    setError(null);
    setPending(true);
    try {
      const result = await deactivateStaffAction({ userId: staffUserId });
      if (!result.ok) {
        setError(result.error);
        setOpen(false);
        return;
      }
      showToast({ body: "Access removed" });
      setOpen(false);
      router.refresh();
    } catch {
      setError("We could not tell if access was removed. Reload this page to check.");
      setOpen(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <VStack gap={1} align="end">
      <Button
        type="button"
        variant="secondary"
        label="Remove access"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      />
      {error ? (
        <div role="alert">
          <Text as="p" type="supporting" className="text-error">
            {error}
          </Text>
        </div>
      ) : null}
      <AlertDialog
        isOpen={open}
        onOpenChange={(next) => {
          // Cancel and Escape wait until the request settles.
          if (!pending) setOpen(next);
        }}
        title="Remove this person's access?"
        description="They are signed out and cannot sign in again. What they did stays in your records."
        actionLabel={
          pending ? "Removing…" : "Remove access"
        }
        actionVariant="destructive"
        isActionLoading={pending}
        onAction={deactivate}
      />
    </VStack>
  );
}
