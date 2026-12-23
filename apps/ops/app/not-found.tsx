import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

export const metadata = { title: "Page not found" };

/** For addresses outside the signed-in screens, so it reads nothing private. */
export default function NotFound() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-body p-6 text-primary">
      <main className="w-full max-w-md">
        <Card padding={8}>
          <VStack gap={4} align="center" className="text-center">
            <Heading level={1}>Page not found</Heading>
            <Text as="p" color="secondary">
              This address does not lead anywhere. Check it, or go to Home.
            </Text>
            <Button label="Go to Home" href="/dashboard" variant="primary" />
          </VStack>
        </Card>
      </main>
    </div>
  );
}
