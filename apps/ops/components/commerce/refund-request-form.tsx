"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { FormField } from "@/components/form-field";
import { requestRefundAction } from "@/lib/commerce";
import { formatInr } from "@/lib/money";

export function RefundRequestForm({
  orderId,
  requestKey: renderedRequestKey,
  refundableAmountMinor,
}: Readonly<{
  orderId: string;
  /** Made by the server for each render, so one form sends one refund. */
  requestKey: string;
  refundableAmountMinor: number;
}>) {
  // A refresh behind the open form must not turn a second press into a second refund.
  const [requestKey] = useState(renderedRequestKey);
  const dialog = useFormDialog();
  const router = useRouter();
  const showToast = useToast();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    dialog?.setBusy(true);
    setMessage(null);
    setFieldErrors({});
    try {
      const result = await requestRefundAction(new FormData(event.currentTarget));
      if (result.ok) {
        showToast({ body: "Refund asked for. Cashfree is sending it." });
        dialog?.close();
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
      dialog?.setBusy(false);
    }
  }

  const amountError = fieldErrors.amount?.[0];
  const reasonError = fieldErrors.reason?.[0];
  return (
    <form onSubmit={submit}>
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="requestKey" value={requestKey} />
      <FormLayout>
        <Text as="p">Up to {formatInr(refundableAmountMinor)} can be refunded.</Text>
        <FormField
          id={`refund-amount-${orderId}`}
          label="Amount in rupees"
          name="amount"
          hint="Like 499 or 499.50."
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
        {message ? <Banner role="alert" status="error" title={message} /> : null}
        <HStack justify="end">
          <Button type="submit" variant="primary" className="min-h-11" label="Send refund" isLoading={pending} />
        </HStack>
      </FormLayout>
    </form>
  );
}
