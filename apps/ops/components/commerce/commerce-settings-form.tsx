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
import { FormField } from "@/components/form-field";
import { updateCommerceSettingsAction } from "@/lib/commerce";

type SettingsValue = {
  flatShippingAmountMinor: number | null;
  freeShippingThresholdMinor: number | null;
  taxTreatment: string | null;
  taxPolicyApproved: boolean;
  taxApprovalReference: string | null;
  catalogLegalApproved: boolean;
  legalApprovalReference: string | null;
  supportChannel: string | null;
  supportOperationsApproved: boolean;
  shippingPolicyApproved: boolean;
  returnsPolicyApproved: boolean;
  cancellationPolicyApproved: boolean;
  checkoutEnabled: boolean;
  updatedAt: Date;
} | null;

const APPROVED_BY = "Who approved it, or where that is written";

function rupees(amountMinor: number | null | undefined) {
  return amountMinor == null ? "" : String(amountMinor / 100);
}

/** The rules a website order follows. One form, because checkout opens only when all of them agree. */
export function CommerceSettingsForm({ settings }: Readonly<{ settings: SettingsValue }>) {
  const { pending, error, fieldError, onSubmit } = useDialogForm({
    action: async (formData) => {
      const result = await updateCommerceSettingsAction(formData);
      return result.ok ? { ok: true } : result;
    },
    successMessage: "Checkout rules saved.",
  });
  const [taxTreatment, setTaxTreatment] = useState(settings?.taxTreatment ?? "");
  const switchError = fieldError("checkoutEnabled");

  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="expectedUpdatedAt" value={settings?.updatedAt.toISOString() ?? "missing"} />
      <VStack gap={6}>
        <SectionCard title="Delivery fee" padded>
          <Grid columns={{ minWidth: 260 }} gap={4}>
            <FormField
              label="Delivery fee in rupees"
              name="flatShippingAmount"
              type="number"
              min="0"
              step="0.01"
              required
              defaultValue={rupees(settings?.flatShippingAmountMinor)}
              error={fieldError("flatShippingAmountMinor")}
            />
            <FormField
              label="Free delivery from, in rupees"
              name="freeShippingThreshold"
              type="number"
              min="0"
              step="0.01"
              defaultValue={rupees(settings?.freeShippingThresholdMinor)}
              error={fieldError("freeShippingThresholdMinor")}
            />
          </Grid>
        </SectionCard>

        <SectionCard title="Tax" padded>
          <FormLayout>
            <Selector
              id="taxTreatment"
              label="Tax in the price"
              htmlName="taxTreatment"
              isRequired
              placeholder="Choose what your accountant agreed"
              value={taxTreatment}
              onChange={(next) => setTaxTreatment(next)}
              options={[
                { value: "prices_include_approved_tax", label: "Prices already include tax" },
                { value: "no_tax_collected_owner_approved", label: "No tax is charged" },
              ]}
              width="100%"
              status={fieldError("taxTreatment") ? { type: "error", message: "Choose one." } : undefined}
            />
            <ApprovalCheckbox name="taxPolicyApproved" label="Tax approved" defaultChecked={settings?.taxPolicyApproved ?? false} />
            <FormField label={`Tax: ${APPROVED_BY.toLowerCase()}`} name="taxApprovalReference" defaultValue={settings?.taxApprovalReference ?? ""} error={fieldError("taxApprovalReference")} />
          </FormLayout>
        </SectionCard>

        <SectionCard title="Customer help" padded>
          <FormLayout>
            <FormField
              label="Email or phone customers can use"
              name="supportChannel"
              required
              defaultValue={settings?.supportChannel ?? ""}
              error={fieldError("supportChannel")}
            />
            <ApprovalCheckbox name="supportOperationsApproved" label="Customer help approved: somebody answers every message" defaultChecked={settings?.supportOperationsApproved ?? false} />
          </FormLayout>
        </SectionCard>

        <SectionCard title="Approvals" padded>
          <FormLayout>
            <ApprovalCheckbox name="catalogLegalApproved" label="Perfume names and legal wording approved" defaultChecked={settings?.catalogLegalApproved ?? false} />
            <FormField label={`Names and wording: ${APPROVED_BY.toLowerCase()}`} name="legalApprovalReference" defaultValue={settings?.legalApprovalReference ?? ""} error={fieldError("legalApprovalReference")} />
            <ApprovalCheckbox name="shippingPolicyApproved" label="Delivery page approved" defaultChecked={settings?.shippingPolicyApproved ?? false} />
            <ApprovalCheckbox name="returnsPolicyApproved" label="Returns page approved" defaultChecked={settings?.returnsPolicyApproved ?? false} />
            <ApprovalCheckbox name="cancellationPolicyApproved" label="Cancellation page approved" defaultChecked={settings?.cancellationPolicyApproved ?? false} />
          </FormLayout>
        </SectionCard>

        <SectionCard title="Checkout" description="It can be turned on only when every step under “Before you open” is done." padded>
          <FormLayout>
            <ApprovalCheckbox name="checkoutEnabled" label="Let customers order on the website" defaultChecked={settings?.checkoutEnabled ?? false} />
            {error ? <Banner status="error" title={switchError ?? error} role="alert" /> : null}
            <HStack justify="end">
              <Button type="submit" variant="primary" className="min-h-11" label="Save checkout rules" isLoading={pending} />
            </HStack>
          </FormLayout>
        </SectionCard>
      </VStack>
    </form>
  );
}
