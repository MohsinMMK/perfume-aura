/** Hands the browser to Cashfree's payment page. Resolves only if it could not open. */
export async function openCashfreeCheckout(
  input: Readonly<{ paymentSessionId: string; mode: "sandbox" | "production" }>,
): Promise<void> {
  const { load } = await import("@cashfreepayments/cashfree-js");
  const cashfree = await load({ mode: input.mode });
  if (!cashfree) throw new Error("The payment page could not be loaded. Try again.");
  const result = await cashfree.checkout({
    paymentSessionId: input.paymentSessionId,
    redirectTarget: "_self",
  });
  if (result.error) {
    throw new Error(result.error.message ?? "The payment page could not be opened. Try again.");
  }
}
