"use client";

import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { FormField } from "@/components/form-field";
import { SELLABLE_FIELD_PREFIX } from "@/lib/commerce-fulfilment";

export type SellableItem = Readonly<{
  orderItemId: string;
  productName: string;
  sizeMl: number;
  quantity: number;
}>;

/**
 * How many of the bottles that came back can be sold again. Each starts empty,
 * so staff count them rather than accept a guess.
 */
export function SellableBottlesFields({
  idPrefix,
  items,
  error,
}: Readonly<{ idPrefix: string; items: readonly SellableItem[]; error?: string | undefined }>) {
  return (
    <VStack gap={3}>
      <Text as="p" type="supporting">
        Count the bottles that are sealed and undamaged. Those go back to stock; the rest do not. Enter 0 if none can be sold.
      </Text>
      {items.map((item) => (
        <FormField
          key={item.orderItemId}
          id={`${idPrefix}-${item.orderItemId}`}
          label={`${item.productName} ${item.sizeMl} ml: fit to sell, of ${item.quantity}`}
          name={`${SELLABLE_FIELD_PREFIX}${item.orderItemId}`}
          type="number"
          min={0}
          step={1}
          required
          inputClassName="min-h-11"
          {...(error ? { error } : {})}
        />
      ))}
    </VStack>
  );
}
