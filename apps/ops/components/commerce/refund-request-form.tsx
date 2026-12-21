"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { FormField } from "@/components/form-field";
import { requestRefundAction } from "@/lib/commerce";
import { formatInr } from "@/lib/money";

export function RefundRequestForm({
  orderId,
  requestKey,
  refundableAmountMinor,
}: Readonly<{
  orderId: string;
  /** Made by the server for each render, so one form sends one refund. */
  requestKey: string;
  /** What is left to refund; the orders list does not load it. */
  refundableAmountMinor?: number;
}>) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    setPending(true);
    setMessage(null);
    setFieldErrors({});
    try {
      const result = await requestRefundAction(new FormData(form));
      if (result.ok) {
        form.reset();
        showToast({ body: "Refund requested; Cashfree is processing it" });
        router.refresh();
        return;
      }
      setMessage(result.error);
      setFieldErrors(result.fieldErrors ?? {});
      // The saved refund may replace this form on the refreshed page, so an
      // outcome that is not about a field is also shown outside it.
      if (!result.fieldErrors) showToast({ body: result.error, type: "error" });
    } catch {
      setMessage("The page lost contact before the result came back. Refresh to see whether the refund was sent.");
    } finally {
      setPending(false);
    }
  }

  const amountError = fieldErrors.amount?.[0];
  const reasonError = fieldErrors.reason?.[0];
  return (
    <details className="mt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-medium text-primary underline underline-offset-4">Refund</summary>
      <form onSubmit={submit} className="mt-3 grid min-w-[18rem] gap-3 rounded-md border border-border bg-surface p-3">
        <input type="hidden" name="orderId" value={orderId} />
        <input type="hidden" name="requestKey" value={requestKey} />
        {refundableAmountMinor === undefined ? null : (
          <Text as="p" type="supporting">Up to {formatInr(refundableAmountMinor)} can be refunded.</Text>
        )}
        <FormField
          id={`refund-amount-${orderId}`}
          label="Amount (INR)"
          name="amount"
          placeholder="499.00"
          hint="In rupees, like 499 or 499.50."
          required
          inputClassName="min-h-11"
          {...(amountError ? { error: amountError } : {})}
        />
        <FormField
          id={`refund-reason-${orderId}`}
          label="Reason"
          name="reason"
          required
          hint="5 to 100 characters. Sent to Cashfree."
          inputClassName="min-h-11"
          {...(reasonError ? { error: reasonError } : {})}
        />
        <Button type="submit" variant="primary" className="min-h-11" label={pending ? "Requesting…" : "Request refund"} isLoading={pending} />
        {message ? <Text as="p" type="supporting" role="status">{message}</Text> : null}
      </form>
    </details>
  );
}
