"use client";

import * as Sentry from "@sentry/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { VStack } from "@astryxdesign/core/VStack";
import { PageHeader } from "@/components/page-header";

/** One page failed; the menu stays, so people can carry on elsewhere. */
export default function DashboardError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Something went wrong" />
      <Card variant="muted">
        <EmptyState
          headingLevel={2}
          title="This page did not load"
          description="If you were saving something, check it before you save again."
          actions={
            <Button
              label="Try again"
              variant="primary"
              isLoading={pending}
              // `reset` alone would show the same failed answer from the server.
              onClick={() =>
                startTransition(() => {
                  router.refresh();
                  reset();
                })
              }
            />
          }
        />
      </Card>
    </VStack>
  );
}
