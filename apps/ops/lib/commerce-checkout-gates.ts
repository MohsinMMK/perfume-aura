/**
 * What must be true before customers can order on the website. The settings
 * action refuses to turn checkout on without these, and the "Before you open"
 * list shows the same answers. Callers check `commerce.release-gates.manage`.
 */
import {
  and,
  availableToOrder,
  count,
  db,
  eq,
  productMedia,
  productPublications,
  products,
  productVariants,
  shippingServiceability,
  sql,
  variantPrices,
} from "@perfume-aura/db";
import { approvedDeliveryCharge } from "@perfume-aura/db/delivery-charge";
import { deliverableServiceabilityCondition } from "./commerce-serviceability";
import { formatInr } from "./money";

type Reader = Pick<typeof db, "select">;

/** The approved delivery fees and help address; checkout refuses to open with others. */
export const CHECKOUT_POLICY = {
  deliveryFeeMinor: approvedDeliveryCharge.flatShippingAmountMinor,
  freeDeliveryFromMinor: approvedDeliveryCharge.freeShippingThresholdMinor,
  supportEmail: "support@perfumeaura.com",
} as const;

type CheckoutSettings = Readonly<{
  flatShippingAmountMinor: number | null;
  freeShippingThresholdMinor: number | null;
  taxPolicyApproved: boolean;
  taxApprovalReference: string | null;
  catalogLegalApproved: boolean;
  legalApprovalReference: string | null;
  supportChannel: string | null;
  supportOperationsApproved: boolean;
  shippingPolicyApproved: boolean;
  returnsPolicyApproved: boolean;
  cancellationPolicyApproved: boolean;
}>;

export type OpeningStep = Readonly<{ label: string; isDone: boolean; todo: string; href: string }>;

const isReference = (value: string | null | undefined) => (value ?? "").trim().length >= 3;

/** Every rule `updateCommerceSettingsAction` checks before checkout may open, one line each. */
export function openingSteps(
  settings: CheckoutSettings | null,
  readiness: Readonly<{ perfumes: number; pinCodes: number }>,
): OpeningStep[] {
  const rules = "/commerce/settings";
  return [
    {
      label: "A perfume customers can order",
      isDone: readiness.perfumes > 0,
      todo: "Publish a perfume that has a price, an approved photo and bottles or oil.",
      href: "/commerce/catalog",
    },
    {
      label: "A place you deliver to",
      isDone: readiness.pinCodes > 0,
      todo: "Add the PIN codes you deliver to.",
      href: "/commerce/settings?tab=areas",
    },
    {
      label: "Delivery fee",
      isDone: settings?.flatShippingAmountMinor === CHECKOUT_POLICY.deliveryFeeMinor
        && settings.freeShippingThresholdMinor === CHECKOUT_POLICY.freeDeliveryFromMinor,
      todo: `Set ${formatInr(CHECKOUT_POLICY.deliveryFeeMinor)} for delivery, free from ${formatInr(CHECKOUT_POLICY.freeDeliveryFromMinor)}.`,
      href: rules,
    },
    {
      label: "Tax",
      isDone: Boolean(settings?.taxPolicyApproved) && isReference(settings?.taxApprovalReference),
      todo: "Choose how tax works and approve it.",
      href: rules,
    },
    {
      label: "Perfume names and legal wording",
      isDone: Boolean(settings?.catalogLegalApproved) && isReference(settings?.legalApprovalReference),
      todo: "Approve them and note who agreed.",
      href: rules,
    },
    {
      label: "Customer help",
      isDone: Boolean(settings?.supportOperationsApproved)
        && settings?.supportChannel?.trim().toLowerCase() === CHECKOUT_POLICY.supportEmail,
      todo: `Use ${CHECKOUT_POLICY.supportEmail} and approve who answers it.`,
      href: rules,
    },
    {
      label: "Delivery, returns and cancellation pages",
      isDone: Boolean(settings?.shippingPolicyApproved && settings.returnsPolicyApproved && settings.cancellationPolicyApproved),
      todo: "Read all three pages and approve them.",
      href: rules,
    },
  ];
}

/** Perfumes a customer could order now, and PIN codes they could order to. */
export async function readCheckoutReadiness(reader: Reader): Promise<{ perfumes: number; pinCodes: number }> {
  const [catalog] = await reader.select({
    total: sql<number>`count(distinct ${products.id})::int`,
  }).from(products)
    .innerJoin(productPublications, eq(productPublications.productId, products.id))
    .innerJoin(productVariants, and(
      eq(productVariants.productId, products.id),
      eq(productVariants.status, "active"),
      sql`${productVariants.costCents} > 0`,
      sql`${availableToOrder(productVariants.id)} > 0`,
    ))
    .innerJoin(variantPrices, and(
      eq(variantPrices.variantId, productVariants.id),
      eq(variantPrices.active, true),
      sql`${variantPrices.approvedAt} IS NOT NULL`,
      sql`${variantPrices.approvalReference} IS NOT NULL`,
      sql`${variantPrices.amountMinor} > 0`,
    ))
    .innerJoin(productMedia, and(
      eq(productMedia.productId, products.id),
      eq(productMedia.kind, "pack"),
      eq(productMedia.position, 0),
      sql`${productMedia.approvedAt} IS NOT NULL`,
      sql`${productMedia.approvalReference} IS NOT NULL`,
    ))
    .where(and(
      eq(products.status, "active"),
      eq(productPublications.status, "published"),
      sql`${productPublications.legalApprovedAt} IS NOT NULL`,
      sql`${productPublications.legalApprovalReference} IS NOT NULL`,
      sql`${productPublications.contentApprovedAt} IS NOT NULL`,
      sql`${productPublications.contentApprovalReference} IS NOT NULL`,
      sql`${productPublications.mediaApprovedAt} IS NOT NULL`,
      sql`${productPublications.mediaApprovalReference} IS NOT NULL`,
    ));
  const [delivery] = await reader.select({ total: count(shippingServiceability.postalCode) })
    .from(shippingServiceability)
    .where(deliverableServiceabilityCondition());
  return { perfumes: Number(catalog?.total ?? 0), pinCodes: Number(delivery?.total ?? 0) };
}
