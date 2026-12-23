"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/VStack";
import { useDialogForm } from "@/components/commerce/use-dialog-form";
import { TextAreaField } from "@/components/form-field";
import { updateCommerceReturnStatusAction } from "@/lib/commerce";
import {
  returnStatusTransitions,
  type CommerceReturnStatus,
} from "@/lib/commerce-lifecycle";
import { statusWord } from "@/lib/status-words";
import { SellableBottlesFields, type SellableItem } from "./sellable-bottles-fields";

/** Moves an open return one step. A finished return has no form. */
export function ReturnStatusForm({
  returnId,
  status,
  items,
}: Readonly<{
  returnId: string;
  status: CommerceReturnStatus;
  items: readonly SellableItem[];
}>) {
  const steps = returnStatusTransitions[status].filter((next) => next !== status);
  const [nextStatus, setNextStatus] = useState<string>(steps[0] ?? status);
  const form = useDialogForm({ action: updateCommerceReturnStatusAction, successMessage: "Return updated." });
  const isRefusal = nextStatus === "rejected" || nextStatus === "cancelled";

  return (
    <form onSubmit={form.onSubmit}>
      <input type="hidden" name="returnId" value={returnId} />
      <input type="hidden" name="expectedStatus" value={status} />
      <VStack gap={4}>
        <Selector
          label="Move to"
          htmlName="status"
          value={nextStatus}
          onChange={(next) => setNextStatus(next)}
          options={steps.map((value) => ({ value, label: statusWord("customerReturn", value).label }))}
          description={nextStatus === "refunded" ? "Only after the refund on the order shows as refunded." : undefined}
          width="100%"
        />
        {nextStatus === "received" ? (
          <SellableBottlesFields idPrefix={`return-sellable-${returnId}`} items={items} error={form.fieldError("sellable")} />
        ) : null}
        <TextAreaField
          id={`return-resolution-${returnId}`}
          label="Message to the customer"
          name="resolutionNotes"
          required={isRefusal}
          hint={isRefusal
            ? "Say why. The customer sees this."
            : nextStatus === "approved" ? "Say where and how to send the bottles back." : "The customer sees this."}
          error={form.fieldError("resolutionNotes")}
          rows={3}
        />
        {form.error ? <Banner status="error" title={form.error} role="alert" /> : null}
        <HStack justify="end">
          <Button type="submit" variant="primary" label="Save" isLoading={form.pending} />
        </HStack>
      </VStack>
    </form>
  );
}
