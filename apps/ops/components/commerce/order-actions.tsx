"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { TextAreaField } from "@/components/form-field";
import { cancelOrderAction, receiveReturnedParcelAction, resendRefundAction } from "@/lib/commerce";
import { formatInr } from "@/lib/money";
import { OrderActionDialog } from "./order-action-dialog";
import { SellableBottlesFields, type SellableItem } from "./sellable-bottles-fields";

export function CancelOrderButton({
  orderId,
  orderNumber,
  shipmentUpdatedAt,
  bottles,
  refundAmountMinor,
  reasonMaxLength,
}: Readonly<{
  orderId: string;
  orderNumber: string;
  /** Sent back so a page opened before a shipment change is refused. */
  shipmentUpdatedAt: string | null;
  bottles: number;
  refundAmountMinor: number;
  reasonMaxLength: number;
}>) {
  const id = useId();
  return (
    <OrderActionDialog
      label="Cancel order"
      title={`Cancel ${orderNumber}`}
      subtitle="This cannot be undone. The order can no longer be shipped."
      submitLabel="Cancel order"
      isDestructive
      successMessage={`${orderNumber} cancelled`}
      failureMessage="The page lost contact before the result came back. Reload to see whether the order was cancelled."
      action={cancelOrderAction}
    >
      {(errors) => (
        <>
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="expectedUpdatedAt" value={shipmentUpdatedAt ?? ""} />
          <Text as="p">
            {bottles === 1 ? "1 bottle goes" : `${bottles} bottles go`} back to stock.{" "}
            {refundAmountMinor > 0
              ? `${formatInr(refundAmountMinor)} is refunded to the customer through Cashfree.`
              : "Nothing is left to refund."}
          </Text>
          <TextAreaField
            id={`${id}-reason`}
            label="Why the order is cancelled"
            name="reason"
            required
            hint={`5 to ${reasonMaxLength} characters. Saved with the refund and sent to Cashfree.`}
            {...(errors.reason ? { error: errors.reason } : {})}
          />
        </>
      )}
    </OrderActionDialog>
  );
}

export function ReceiveParcelButton({
  orderId,
  orderNumber,
  items,
}: Readonly<{ orderId: string; orderNumber: string; items: readonly SellableItem[] }>) {
  const id = useId();
  return (
    <OrderActionDialog
      label="Parcel received back"
      title={`Parcel received back · ${orderNumber}`}
      subtitle="Record this once, when the returned parcel is in your hands. It does not refund the customer."
      submitLabel="Save"
      successMessage={`${orderNumber}: parcel received back`}
      failureMessage="The page lost contact before the result came back. Reload to see whether it was saved."
      action={receiveReturnedParcelAction}
    >
      {(errors) => (
        <>
          <input type="hidden" name="orderId" value={orderId} />
          <SellableBottlesFields idPrefix={id} items={items} error={errors.sellable} />
        </>
      )}
    </OrderActionDialog>
  );
}

/** Repeats a refund Cashfree never confirmed, under the same reference. */
export function ResendRefundButton({ refundId }: Readonly<{ refundId: string }>) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, setPending] = useState(false);

  async function resend() {
    if (pending) return;
    setPending(true);
    const formData = new FormData();
    formData.set("refundId", refundId);
    try {
      const result = await resendRefundAction(formData);
      showToast(result.ok
        ? { body: "Refund asked for again. Cashfree is sending it." }
        : { body: result.error, type: "error" });
      router.refresh();
    } catch {
      showToast({ body: "The page lost contact. Reload to see what happened to the refund.", type: "error" });
    } finally {
      setPending(false);
    }
  }

  return (
    <Button type="button" label="Send again" variant="secondary" className="min-h-11" isLoading={pending} onClick={resend} />
  );
}
