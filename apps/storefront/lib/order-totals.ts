import { approvedDeliveryCharge } from "@perfume-aura/db/delivery-charge";
import { formatMoney } from "./money";

// The one delivery-charge rule. Checkout charges from it on the server; the
// checkout page shows the same numbers. All amounts are integer INR paise.

export type DeliveryChargePolicy = Readonly<{
  flatShippingAmountMinor: number;
  freeShippingThresholdMinor: number;
}>;

export type OrderTotals = Readonly<{
  subtotalAmountMinor: number;
  shippingAmountMinor: number;
  totalAmountMinor: number;
}>;

export function orderTotals(subtotalAmountMinor: number, policy: DeliveryChargePolicy): OrderTotals {
  const shippingAmountMinor = subtotalAmountMinor >= policy.freeShippingThresholdMinor
    ? 0
    : policy.flatShippingAmountMinor;
  return {
    subtotalAmountMinor,
    shippingAmountMinor,
    totalAmountMinor: subtotalAmountMinor + shippingAmountMinor,
  };
}

/** Saved settings may charge customers only the approved delivery amounts. */
export function isApprovedDeliveryCharge<Settings extends Readonly<{
  flatShippingAmountMinor: number | null;
  freeShippingThresholdMinor: number | null;
}>>(settings: Settings): settings is Settings & DeliveryChargePolicy {
  return settings.flatShippingAmountMinor === approvedDeliveryCharge.flatShippingAmountMinor
    && settings.freeShippingThresholdMinor === approvedDeliveryCharge.freeShippingThresholdMinor;
}

const inr = (amountMinor: number) => formatMoney({ currency: "INR", amountMinor });
export const deliveryFeeText = inr(approvedDeliveryCharge.flatShippingAmountMinor);
export const freeDeliveryFromText = inr(approvedDeliveryCharge.freeShippingThresholdMinor);

/** How far these products are from free delivery. `message` is what the shopper reads. */
export function freeDeliveryProgress(subtotalAmountMinor: number): Readonly<{
  isFree: boolean;
  /** From 0 to 1. */
  progress: number;
  message: string;
}> {
  const threshold = approvedDeliveryCharge.freeShippingThresholdMinor;
  const isFree = subtotalAmountMinor >= threshold;
  return {
    isFree,
    progress: isFree ? 1 : subtotalAmountMinor / threshold,
    message: isFree
      ? "You get free delivery."
      : `Add ${inr(threshold - subtotalAmountMinor)} more for free delivery.`,
  };
}

/** Shown above the cart total, while checkout is closed and no charge may be promised. */
export const cartDeliveryNote = "Delivery: calculated at checkout from your PIN";
