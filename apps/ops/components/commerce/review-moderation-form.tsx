"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { useDialogForm } from "@/components/commerce/use-dialog-form";
import { moderateCommerceReviewAction } from "@/lib/commerce";

type ReviewStatus = "pending" | "approved" | "rejected";

const choices = [
  { status: "approved", label: "Show on website" },
  { status: "rejected", label: "Hide" },
  { status: "pending", label: "Decide later" },
] as const;

/** One button for each other place the review can go. */
export function ReviewModerationForm({
  reviewId,
  status,
  about,
}: Readonly<{
  reviewId: string;
  status: ReviewStatus;
  /** Names the review for screen readers, since every row repeats the buttons. */
  about: string;
}>) {
  const form = useDialogForm({ action: moderateCommerceReviewAction, successMessage: "Review updated." });

  function choose(next: ReviewStatus) {
    const formData = new FormData();
    formData.set("reviewId", reviewId);
    formData.set("expectedStatus", status);
    formData.set("status", next);
    void form.save(formData);
  }

  return (
    <VStack gap={2}>
      <HStack gap={2} wrap="wrap">
        {choices.filter((choice) => choice.status !== status).map((choice) => (
          <Button
            key={choice.status}
            type="button"
            label={choice.label}
            aria-label={`${choice.label}: ${about}`}
            variant={choice.status === "pending" ? "ghost" : "secondary"}
            className="min-h-11"
            isLoading={form.pending}
            onClick={() => choose(choice.status)}
          />
        ))}
      </HStack>
      {form.error ? <Banner status="error" title={form.error} role="alert" /> : null}
    </VStack>
  );
}
