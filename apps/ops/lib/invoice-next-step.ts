/** What an invoice needs next, so its page can lead with one button. */
type InvoiceState = Readonly<{
  status: "draft" | "issued" | "paid" | "void";
  amountPaidCents: number;
  balanceCents: number;
  lines: readonly Readonly<{
    variantId: string | null;
    quantity: number;
    quantityFulfilled: number;
  }>[];
}>;

export type InvoiceStep = "add_item" | "issue" | "take_payment" | "hand_over";

export type InvoiceProgress = {
  /** Bottles on the invoice, leaving out items typed by hand. */
  bottles: number;
  handedOver: number;
  toHandOver: number;
  canCancel: boolean;
  next: InvoiceStep | null;
  words: string;
};

export function invoiceProgress(
  invoice: InvoiceState,
  can: Readonly<{ takePayment: boolean }>,
): InvoiceProgress {
  const bottleLines = invoice.lines.filter((line) => line.variantId);
  const bottles = bottleLines.reduce((total, line) => total + line.quantity, 0);
  const handedOver = bottleLines.reduce((total, line) => total + line.quantityFulfilled, 0);
  const toHandOver = bottles - handedOver;
  const progress = {
    bottles,
    handedOver,
    toHandOver,
    canCancel:
      invoice.status === "issued" && invoice.amountPaidCents === 0 && handedOver === 0,
  };

  if (invoice.status === "void") {
    return { ...progress, next: null, words: "Cancelled. Nothing can be paid or handed over." };
  }
  if (invoice.status === "draft") {
    return invoice.lines.length === 0
      ? { ...progress, next: "add_item", words: "Next: add what the customer is buying." }
      : { ...progress, next: "issue", words: "Next: issue it to give it a number." };
  }
  if (invoice.status === "issued" && invoice.balanceCents > 0 && can.takePayment) {
    return { ...progress, next: "take_payment", words: "Next: record the payment." };
  }
  if (toHandOver > 0) {
    return { ...progress, next: "hand_over", words: "Next: hand over the bottles." };
  }
  return {
    ...progress,
    next: null,
    words: invoice.balanceCents > 0 ? "Waiting for payment." : "Nothing left to do.",
  };
}
