"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";

export type PhoneMatchOption = {
  id: string;
  name: string;
  phone: string | null;
  city: string | null;
  addedOn: string;
};

/** Says where and when they were saved once two of them share a name. */
function matchLabel(
  verb: string,
  customer: PhoneMatchOption,
  matches: readonly PhoneMatchOption[],
) {
  const isNameShared = matches.some(
    (other) => other.id !== customer.id && other.name === customer.name,
  );
  if (!isNameShared) return `${verb} ${customer.name}`;
  return [`${verb} ${customer.name}`, customer.city, `added ${customer.addedOn}`]
    .filter(Boolean)
    .join(", ");
}

/** Asks whether the customer being saved is someone saved already. */
export function PhoneMatch({
  matches,
  onUse,
  onSeparate,
  isPending = false,
  isEditing = false,
}: {
  matches: readonly PhoneMatchOption[];
  onUse: (customer: PhoneMatchOption) => void;
  onSeparate: () => void;
  isPending?: boolean;
  /** The person already has a record, so nothing is being added. */
  isEditing?: boolean;
}) {
  return (
    <VStack gap={3}>
      <Banner
        status="warning"
        role="alert"
        title={
          matches.length === 1
            ? `${matches[0]!.name} already has this number`
            : "These customers already have this number"
        }
        description="Is it the same person, or someone who shares the phone?"
      />
      <HStack gap={2} wrap="wrap">
        {matches.map((customer) => (
          <Button
            key={customer.id}
            type="button"
            label={matchLabel(isEditing ? "Open" : "Use", customer, matches)}
            variant="secondary"
            className="min-h-11"
            isDisabled={isPending}
            onClick={() => onUse(customer)}
          />
        ))}
        <Button
          type="button"
          label={isEditing ? "Save, they share the phone" : "Save as a separate customer"}
          variant="ghost"
          className="min-h-11"
          isLoading={isPending}
          onClick={onSeparate}
        />
      </HStack>
    </VStack>
  );
}
