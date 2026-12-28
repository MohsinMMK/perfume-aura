import { commerceSettings, db, eq, isCheckoutTaxTreatment } from "@perfume-aura/db";
import { approvedDeliveryCharge } from "@perfume-aura/db/delivery-charge";
import { isPublicCatalogEnabled } from "./catalog-policy";
import { deliveryFeeText, freeDeliveryFromText } from "./order-totals";

export type ApprovedCommercePolicy = Readonly<{
  flatShippingAmountMinor: number;
  freeShippingThresholdMinor: number;
  supportChannel: "support@perfumeaura.com";
  deliveryArea: "We deliver across India, to the PIN codes our road couriers reach.";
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

/** Why saved commerce settings do not allow checkout; empty when they do. */
export function commercePolicyIssues(settings: CommercePolicySettings | null | undefined): readonly string[] {
  if (!settings) return ["Commerce settings are not saved"];
  return ([
    [isCheckoutTaxTreatment(settings.taxTreatment), "Tax treatment is not chosen"],
    [settings.taxPolicyApproved && settings.taxApprovalReference?.trim(), "Tax policy is not approved"],
    [settings.catalogLegalApproved && settings.legalApprovalReference?.trim(), "Catalog legal review is not approved"],
    [settings.supportOperationsApproved, "Support is not approved"],
    [settings.shippingPolicyApproved, "Shipping policy is not approved"],
    [settings.returnsPolicyApproved, "Returns policy is not approved"],
    [settings.cancellationPolicyApproved, "Cancellation policy is not approved"],
    [settings.flatShippingAmountMinor === approvedDeliveryCharge.flatShippingAmountMinor, `Delivery fee must be ${deliveryFeeText}`],
    [settings.freeShippingThresholdMinor === approvedDeliveryCharge.freeShippingThresholdMinor, `Free delivery must start at ${freeDeliveryFromText}`],
    [settings.supportChannel?.toLowerCase() === "support@perfumeaura.com", "Support channel must be support@perfumeaura.com"],
    [settings.checkoutEnabled, "Checkout is off"],
  ] as const).flatMap(([isMet, issue]) => (isMet ? [] : [issue]));
}

export function resolveApprovedCommercePolicy(
  settings: CommercePolicySettings | null | undefined,
  release: Readonly<{ publicRelease: boolean; checkoutReleaseApproved: boolean }>,
): ApprovedCommercePolicy | null {
  if (
    !release.publicRelease ||
    !release.checkoutReleaseApproved ||
    !settings ||
    settings.flatShippingAmountMinor === null ||
    settings.freeShippingThresholdMinor === null ||
    commercePolicyIssues(settings).length > 0
  ) return null;

  return {
    flatShippingAmountMinor: settings.flatShippingAmountMinor,
    freeShippingThresholdMinor: settings.freeShippingThresholdMinor,
    supportChannel: "support@perfumeaura.com",
    deliveryArea: "We deliver across India, to the PIN codes our road couriers reach.",
    deliveryEstimate: "Each PIN code has its own business-day estimate, shown when you check it.",
    cancellationSummary: "Cancellation is available before dispatch.",
    returnsSummary: "Unopened products may be requested for return within seven days of delivery. Damaged or incorrect items must be reported to support.",
  };
}

async function loadCommerceSettings(): Promise<CommercePolicySettings | undefined> {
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
  return settings;
}

/** Reads the saved settings whether or not the store is released. */
export async function loadCommercePolicyIssues(): Promise<readonly string[]> {
  return commercePolicyIssues(await loadCommerceSettings());
}

export async function loadApprovedCommercePolicy(): Promise<ApprovedCommercePolicy | null> {
  if (
    !process.env.DATABASE_URL ||
    !isPublicCatalogEnabled() ||
    process.env.STOREFRONT_CHECKOUT_RELEASE_APPROVED !== "true"
  ) return null;

  return resolveApprovedCommercePolicy(await loadCommerceSettings(), {
    publicRelease: isPublicCatalogEnabled(),
    checkoutReleaseApproved: process.env.STOREFRONT_CHECKOUT_RELEASE_APPROVED === "true",
  });
}
