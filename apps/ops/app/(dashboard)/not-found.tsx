import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { VStack } from "@astryxdesign/core/VStack";
import { PageHeader } from "@/components/page-header";

/** A record that is gone or never existed; the menu stays. */
export default function RecordNotFound() {
  return (
    <VStack gap={6} className="mx-auto w-full max-w-6xl">
      <PageHeader title="Not found" />
      <Card variant="muted">
        <EmptyState
          headingLevel={2}
          title="There is nothing at this address"
          description="It may have been removed, or the link may be wrong."
          actions={<Button label="Go to Home" href="/dashboard" variant="primary" />}
        />
      </Card>
    </VStack>
  );
}
