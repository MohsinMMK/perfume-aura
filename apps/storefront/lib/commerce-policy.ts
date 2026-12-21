import { commerceSettings, db, eq } from "@perfume-aura/db";
import { isPublicCatalogEnabled } from "./catalog-policy";

export type ApprovedCommercePolicy = Readonly<{
  flatShippingAmountMinor: number;
  freeShippingThresholdMinor: number;
  supportChannel: "support@perfumeaura.com";
  deliveryArea: "We currently deliver within Telangana only.";
  deliveryEstimate: "Each PIN code has its own business-day estimate, shown when you check it.";
  cancellationSummary: "Cancellation is available before dispatch.";
  returnsSummary: "Unopened products may be requested for return within seven days of delivery. Damaged or incorrect items must be reported to support.";
}>;

type CommercePolicySettings = Readonly<{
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
}>;

export function resolveApprovedCommercePolicy(
  settings: CommercePolicySettings | null | undefined,
  release: Readonly<{ publicRelease: boolean; checkoutReleaseApproved: boolean }>,
): ApprovedCommercePolicy | null {
  if (
    !release.publicRelease ||
    !release.checkoutReleaseApproved ||
    !settings?.checkoutEnabled ||
    // The only treatment checkout and the settlement function accept.
    settings.taxTreatment !== "prices_include_approved_tax" ||
    !settings.taxPolicyApproved ||
    !settings.taxApprovalReference?.trim() ||
    !settings.catalogLegalApproved ||
    !settings.legalApprovalReference?.trim() ||
    !settings.supportOperationsApproved ||
    !settings.shippingPolicyApproved ||
    !settings.returnsPolicyApproved ||
    !settings.cancellationPolicyApproved ||
    settings.flatShippingAmountMinor !== 9_900 ||
    settings.freeShippingThresholdMinor !== 99_900 ||
    settings.supportChannel?.toLowerCase() !== "support@perfumeaura.com"
  ) return null;

  return {
    flatShippingAmountMinor: settings.flatShippingAmountMinor,
    freeShippingThresholdMinor: settings.freeShippingThresholdMinor,
    supportChannel: "support@perfumeaura.com",
    deliveryArea: "We currently deliver within Telangana only.",
    deliveryEstimate: "Each PIN code has its own business-day estimate, shown when you check it.",
    cancellationSummary: "Cancellation is available before dispatch.",
    returnsSummary: "Unopened products may be requested for return within seven days of delivery. Damaged or incorrect items must be reported to support.",
  };
}

export async function loadApprovedCommercePolicy(): Promise<ApprovedCommercePolicy | null> {
  if (
    !process.env.DATABASE_URL ||
    !isPublicCatalogEnabled() ||
    process.env.STOREFRONT_CHECKOUT_RELEASE_APPROVED !== "true"
  ) return null;

  const [settings] = await db.select({
    flatShippingAmountMinor: commerceSettings.flatShippingAmountMinor,
    freeShippingThresholdMinor: commerceSettings.freeShippingThresholdMinor,
    taxTreatment: commerceSettings.taxTreatment,
    taxPolicyApproved: commerceSettings.taxPolicyApproved,
    taxApprovalReference: commerceSettings.taxApprovalReference,
    catalogLegalApproved: commerceSettings.catalogLegalApproved,
    legalApprovalReference: commerceSettings.legalApprovalReference,
    supportChannel: commerceSettings.supportChannel,
    supportOperationsApproved: commerceSettings.supportOperationsApproved,
    shippingPolicyApproved: commerceSettings.shippingPolicyApproved,
    returnsPolicyApproved: commerceSettings.returnsPolicyApproved,
    cancellationPolicyApproved: commerceSettings.cancellationPolicyApproved,
    checkoutEnabled: commerceSettings.checkoutEnabled,
  }).from(commerceSettings)
    .where(eq(commerceSettings.id, "primary"))
    .limit(1);

  return resolveApprovedCommercePolicy(settings, {
    publicRelease: isPublicCatalogEnabled(),
    checkoutReleaseApproved: process.env.STOREFRONT_CHECKOUT_RELEASE_APPROVED === "true",
  });
}
