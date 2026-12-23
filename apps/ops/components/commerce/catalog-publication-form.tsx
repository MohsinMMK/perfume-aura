"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/VStack";
import { SectionCard } from "@/components/astryx/section-card";
import { ApprovalCheckbox } from "@/components/commerce/catalog-commercial-controls";
import { useDialogForm } from "@/components/commerce/use-dialog-form";
import { FormField, TextAreaField } from "@/components/form-field";
import { updateCatalogPublicationAction } from "@/lib/commerce";
import { statusWord } from "@/lib/status-words";

const STATUSES = ["draft", "blocked", "approved", "published", "withdrawn"] as const;

export type CatalogPublicationInitial = Readonly<{
  audience: string;
  baseNotes: readonly string[];
  concentration: string;
  contentApprovalReference: string;
  contentApproved: boolean;
  expectedUpdatedAt: string;
  featuredRank: number | null;
  heartNotes: readonly string[];
  ingredients: string;
  intensity: string;
  legalApprovalReference: string;
  legalApproved: boolean;
  longevityGuidance: string;
  longDescription: string;
  mediaApprovalReference: string;
  mediaApproved: boolean;
  occasion: string;
  productId: string;
  publicName: string;
  publicSlug: string;
  scentFamily: string;
  season: string;
  seoDescription: string;
  seoTitle: string;
  shortDescription: string;
  sillage: string;
  status: (typeof STATUSES)[number];
  topNotes: readonly string[];
  usageInstructions: string;
}>;

/**
 * Everything the website says about one perfume, and whether it may show it.
 * One form with one save, because approvals belong to the exact text they were
 * given for.
 */
export function CatalogPublicationForm({ initial }: Readonly<{ initial: CatalogPublicationInitial }>) {
  const { pending, error, fieldError, onSubmit } = useDialogForm({
    action: updateCatalogPublicationAction,
    successMessage: "Website details saved.",
  });
  const [status, setStatus] = useState<string>(initial.status);
  const text = (name: keyof CatalogPublicationInitial & string, label: string, options: Readonly<{ required?: boolean; hint?: string }> = {}) => (
    <FormField label={label} name={name} defaultValue={String(initial[name] ?? "")} error={fieldError(name)} {...options} />
  );
  const notes = (name: "topNotes" | "heartNotes" | "baseNotes", label: string) => (
    <FormField label={label} name={name} defaultValue={initial[name].join(", ")} hint="Put a comma between notes." error={fieldError(name)} />
  );
  const longText = (name: keyof CatalogPublicationInitial & string, label: string, rows: number, required = false) => (
    <TextAreaField label={label} name={name} defaultValue={String(initial[name] ?? "")} rows={rows} required={required} error={fieldError(name)} />
  );

  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="productId" value={initial.productId} />
      <input type="hidden" name="expectedUpdatedAt" value={initial.expectedUpdatedAt} />
      <VStack gap={6}>
        <SectionCard title="Name and address" padded>
          <Grid columns={{ minWidth: 260 }} gap={4}>
            {text("publicName", "Name on the website", { required: true })}
            {text("publicSlug", "Web address", { required: true, hint: "Small letters, numbers and dashes, such as azure-tides." })}
          </Grid>
        </SectionCard>

        <SectionCard title="Scent" padded>
          <Grid columns={{ minWidth: 260 }} gap={4}>
            {notes("topNotes", "Top notes")}
            {notes("heartNotes", "Heart notes")}
            {notes("baseNotes", "Base notes")}
            {text("scentFamily", "Scent family")}
            {text("concentration", "Concentration")}
            {text("intensity", "Intensity")}
            {text("sillage", "Sillage", { hint: "How far the scent carries." })}
            {text("audience", "Audience")}
            {text("season", "Season")}
            {text("occasion", "Occasion")}
          </Grid>
        </SectionCard>

        <SectionCard title="Descriptions" padded>
          <FormLayout>
            {longText("shortDescription", "Short description", 3, true)}
            {longText("longDescription", "Long description", 6, true)}
            {longText("longevityGuidance", "How long it lasts", 3)}
            {longText("usageInstructions", "How to use", 3)}
            {longText("ingredients", "Ingredients", 3)}
          </FormLayout>
        </SectionCard>

        <SectionCard title="In Google results" padded>
          <FormLayout>
            {text("seoTitle", "Search title", { required: true, hint: "5 to 70 letters." })}
            {text("seoDescription", "Search description", { required: true, hint: "20 to 170 letters." })}
          </FormLayout>
        </SectionCard>

        <SectionCard
          title="Approve and publish"
          description="If you change any text above, untick the first two approvals and save it as “Not on website”. Then read it once more, approve it and publish."
          padded
        >
          <FormLayout>
            {([
              ["legalApproved", "Name and legal wording approved", "legalApprovalReference"],
              ["contentApproved", "Website text approved", "contentApprovalReference"],
              ["mediaApproved", "Photos approved", "mediaApprovalReference"],
            ] as const).map(([name, label, referenceName]) => (
              <Grid key={name} columns={{ minWidth: 260 }} gap={4} align="end">
                <ApprovalCheckbox name={name} label={label} defaultChecked={initial[name]} />
                <FormField
                  label={`${label}: by whom, or where that is written`}
                  name={referenceName}
                  defaultValue={initial[referenceName]}
                  error={fieldError(referenceName)}
                />
              </Grid>
            ))}
            <Grid columns={{ minWidth: 260 }} gap={4}>
              <Selector
                label="Website status"
                htmlName="status"
                value={status}
                onChange={(next) => setStatus(next)}
                options={STATUSES.map((value) => ({ value, label: statusWord("publication", value).label }))}
                width="100%"
              />
              <FormField
                label="Place among featured perfumes"
                name="featuredRank"
                type="number"
                min={0}
                defaultValue={initial.featuredRank ?? ""}
                hint="Leave empty if it is not featured."
                error={fieldError("featuredRank")}
              />
            </Grid>
            {error ? <Banner status="error" title={error} role="alert" /> : null}
            <HStack justify="end">
              <Button type="submit" variant="primary" className="min-h-11" label="Save website details" isLoading={pending} />
            </HStack>
          </FormLayout>
        </SectionCard>
      </VStack>
    </form>
  );
}
