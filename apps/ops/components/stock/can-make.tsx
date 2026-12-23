import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { canMakeReason } from "@/lib/bottle-status";
import { formatQty } from "@/lib/money";
import type { VariantCapacityRow } from "@/lib/production";

/** How many more of one size can be made, and what stops it there. */
export function CanMake({ capacity }: { capacity: VariantCapacityRow | undefined }) {
  if (!capacity) return <Text color="secondary">—</Text>;
  const reason = canMakeReason(capacity);
  return (
    <VStack gap={0.5} align="end">
      {capacity.blocker ? null : <Text hasTabularNumbers>{formatQty(capacity.canMake)}</Text>}
      {reason ? (
        <Text size="sm" color="secondary">
          {reason}
        </Text>
      ) : null}
    </VStack>
  );
}
