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

/** Shown above the cart total, where the delivery charge is not known yet. */
export const cartDeliveryNote = "Delivery: calculated at checkout from your PIN";
