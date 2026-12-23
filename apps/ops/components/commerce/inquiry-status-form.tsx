"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/VStack";
import { useDialogForm } from "@/components/commerce/use-dialog-form";
import { updateInquiryStatusAction } from "@/lib/commerce";
import { statusWord } from "@/lib/status-words";

type InquiryStatus = "new" | "in_progress" | "resolved" | "archived";

/** What the server allows next; an archived message stays archived. */
const nextStatuses: Readonly<Record<InquiryStatus, readonly InquiryStatus[]>> = {
  new: ["new", "in_progress", "resolved", "archived"],
  in_progress: ["new", "in_progress", "resolved", "archived"],
  resolved: ["in_progress", "resolved", "archived"],
  archived: ["archived"],
};

export function InquiryStatusForm({
  inquiryId,
  status,
  updatedAt,
}: Readonly<{ inquiryId: string; status: InquiryStatus; updatedAt: string }>) {
  const [nextStatus, setNextStatus] = useState<string>(status);
  const form = useDialogForm({ action: updateInquiryStatusAction, successMessage: "Message updated." });

  return (
    <form onSubmit={form.onSubmit}>
      <input type="hidden" name="inquiryId" value={inquiryId} />
      <input type="hidden" name="expectedUpdatedAt" value={updatedAt} />
      <VStack gap={3}>
        <Selector
          label="Status"
          htmlName="status"
          value={nextStatus}
          onChange={(next) => setNextStatus(next)}
          options={nextStatuses[status].map((value) => ({ value, label: statusWord("message", value).label }))}
          width="100%"
        />
        {form.error ? <Banner status="error" title={form.error} role="alert" /> : null}
        <HStack justify="end">
          <Button type="submit" variant="primary" label="Save status" isLoading={form.pending} />
        </HStack>
      </VStack>
    </form>
  );
}
