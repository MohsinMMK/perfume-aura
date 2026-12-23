// Checkout refusals the shopper can act on. Kept free of database imports.

/** The browser must discard its request id and submit a fresh checkout. */
export class CheckoutRestartError extends Error {
  readonly code = "CHECKOUT_RESTART";

  constructor(message: string) {
    super(message);
    this.name = "CheckoutRestartError";
  }
}

/** A checkout refusal whose message is safe and useful to show the shopper. */
export class CheckoutUserError extends Error {
  constructor(
    readonly code: "CHECKOUT_IN_PROGRESS" | "PIN_NOT_SERVICEABLE" | "ADDRESS_UNAVAILABLE",
    message: string,
  ) {
    super(message);
    this.name = "CheckoutUserError";
  }
}

const changedDetailsMessage =
  "Your details changed since this checkout started. Submit again to start a new checkout.";
export const checkoutInProgressMessage =
  "A payment for this cart is already open. Finish it from your orders, or the cart is released within an hour.";
export const tooManyOpenCheckoutsMessage =
  "You have several payments open already. Finish one from your orders, or wait up to an hour and try again.";
export const earlierDetailsOpenMessage =
  "A payment with your earlier details is still open. Finish it from your orders, or the cart is released within an hour.";
export const addressUnavailableMessage =
  "That saved address was changed or removed. Check the delivery address, then continue.";
export const checkoutPreparingMessage =
  "This checkout is still being prepared. Wait a moment, then try again.";
export const paymentWindowClosedMessage =
  "The payment window for this checkout has closed. If you paid, the order appears in your account orders shortly. Otherwise the cart is released within an hour; try again then.";

/**
 * Decides what a repeated checkout request id may do. While its payment attempt
 * is open the request id is the shopper's only way back to it, so only a
 * finished attempt tells the browser to discard it and start a new checkout.
 */
export function replayablePaymentSession(existing: Readonly<{
  sameCustomer: boolean;
  sameDetails: boolean;
  orderStatus: string;
  paymentStatus: "created" | "pending" | "succeeded" | "failed" | "cancelled";
  providerSessionId: string | null;
  providerOrderExpiresAt: Date | null;
}>, now: Date = new Date()): string {
  const attemptOpen = existing.paymentStatus === "created" || existing.paymentStatus === "pending";
  if (!existing.sameCustomer) throw new CheckoutRestartError(changedDetailsMessage);
  // Past the provider's order expiry the session cannot take a payment, but a
  // payment begun before it may still settle until the checkout itself expires.
  if (
    attemptOpen &&
    existing.providerOrderExpiresAt !== null &&
    existing.providerOrderExpiresAt.getTime() <= now.getTime()
  ) {
    throw new CheckoutUserError("CHECKOUT_IN_PROGRESS", paymentWindowClosedMessage);
  }
  if (!existing.sameDetails) {
    if (attemptOpen) throw new CheckoutUserError("CHECKOUT_IN_PROGRESS", earlierDetailsOpenMessage);
    throw new CheckoutRestartError(changedDetailsMessage);
  }
  if (existing.paymentStatus === "succeeded") {
    if (existing.orderStatus === "cancelled") {
      throw new CheckoutRestartError("That order was cancelled, so its payment goes back to you. Submit again to start a new checkout.");
    }
    throw new CheckoutRestartError("This order is already paid. You can find it in your account orders.");
  }
  if (!attemptOpen) {
    throw new CheckoutRestartError("This payment session is no longer active. Submit again to start a new checkout.");
  }
  if (!existing.providerSessionId) {
    throw new CheckoutUserError("CHECKOUT_IN_PROGRESS", checkoutPreparingMessage);
  }
  return existing.providerSessionId;
}
