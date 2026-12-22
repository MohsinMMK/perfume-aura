/**
 * The one list of tax treatments checkout may open with. The Ops settings
 * form, the public policy, the cart and checkout all use it, and
 * `bind_storefront_cashfree_payment_attempt` (0025) names the same two values.
 *
 * Either value still needs the tax approval flag and its reference; choosing
 * one approves nothing. No tax is added to an order under either.
 *
 * Pure: no database access, safe to import from unit tests.
 */
export const checkoutTaxTreatments = [
  "prices_include_approved_tax",
  "no_tax_collected_owner_approved",
] as const;
export type CheckoutTaxTreatment = (typeof checkoutTaxTreatments)[number];

export function isCheckoutTaxTreatment(value: string | null | undefined): value is CheckoutTaxTreatment {
  return checkoutTaxTreatments.some((treatment) => treatment === value);
}
