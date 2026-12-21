const openTimeoutMs = 20_000;
const couldNotOpen = "The payment page did not open. Check your connection, then try again.";

/**
 * Hands the browser to Cashfree's payment page. The SDK reports its own errors
 * but not a browser that never leaves, so this gives up after a while instead
 * of leaving the button waiting. Trying again is safe: an order that is still
 * open keeps its payment session.
 */
export async function openCashfreeCheckout(
  input: Readonly<{ paymentSessionId: string; mode: "sandbox" | "production" }>,
): Promise<never> {
  const { load } = await import("@cashfreepayments/cashfree-js");
  const cashfree = await load({ mode: input.mode });
  if (!cashfree) throw new Error("The payment page could not be loaded. Try again.");
  const { error } = await cashfree.checkout({
    paymentSessionId: input.paymentSessionId,
    redirectTarget: "_self",
  });
  if (error) throw new Error(error.message ?? couldNotOpen);
  // The browser is leaving for Cashfree. Still being here later means it did not.
  await new Promise((resolve) => setTimeout(resolve, openTimeoutMs));
  throw new Error(couldNotOpen);
}
