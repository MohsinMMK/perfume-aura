"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@astryxdesign/core/Button";

/** Asks the server for the page again without losing the menu state. */
export function ReloadButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      label="Try again"
      variant="secondary"
      isLoading={pending}
      onClick={() => startTransition(() => router.refresh())}
    />
  );
}
