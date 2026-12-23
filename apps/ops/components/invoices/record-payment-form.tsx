"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import { FormDialog, useFormDialog } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import { formatInr } from "@/lib/money";
import { recordPaymentAction } from "@/lib/payments";
import { PAYMENT_METHOD_WORDS } from "@/lib/status-words";

type PaymentMethod = keyof typeof PAYMENT_METHOD_WORDS;
type PaymentRequest = { idempotencyKey: string; startedAt: string };

function newRequest(): PaymentRequest {
  return { idempotencyKey: crypto.randomUUID(), startedAt: new Date().toISOString() };
}

/**
 * The save key lives out here, not in the form: closing the dialog after a lost
 * answer and trying again must not record the same payment twice.
 */
export function RecordPayment({
  invoiceId,
  balanceCents,
  isPrimary,
}: {
  invoiceId: string;
  balanceCents: number;
  isPrimary: boolean;
}) {
  const [request, setRequest] = useState<PaymentRequest | null>(null);
  return (
    <FormDialog
      label="Record payment"
      title="Record payment"
      subtitle={`${formatInr(balanceCents)} left to pay`}
      variant={isPrimary ? "primary" : "secondary"}
    >
      <RecordPaymentForm
        invoiceId={invoiceId}
        balanceCents={balanceCents}
        request={request}
        onRequestChange={setRequest}
      />
    </FormDialog>
  );
}

function RecordPaymentForm({
  invoiceId,
  balanceCents,
  request,
  onRequestChange,
}: {
  invoiceId: string;
  balanceCents: number;
  request: PaymentRequest | null;
  onRequestChange: (request: PaymentRequest | null) => void;
}) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    dialog?.setBusy(true);
    setError(null);
    setFieldErrors({});
    const fd = new FormData(e.currentTarget);
    const current = request ?? newRequest();
    onRequestChange(current);
    let result: Awaited<ReturnType<typeof recordPaymentAction>>;
    try {
      result = await recordPaymentAction({
        invoiceId,
        idempotencyKey: current.idempotencyKey,
        amount: Number(fd.get("amount")),
        method,
        paidAt: String(fd.get("paidAt") ?? "") || current.startedAt,
        reference: String(fd.get("reference") ?? "").trim() || undefined,
        note: String(fd.get("note") ?? "").trim() || undefined,
      });
    } catch {
      setError("We could not tell if the payment was saved. Press Save payment again; it will not be saved twice.");
      setPending(false);
      dialog?.setBusy(false);
      return;
    }
    setPending(false);
    dialog?.setBusy(false);
    if (!result.ok) {
      setError(result.error);
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    onRequestChange(null);
    showToast({
      body: result.data?.fullyPaid
        ? "Payment saved. The invoice is paid in full."
        : "Payment saved. Some is still left to pay.",
    });
    dialog?.close();
    router.refresh();
  }

  const methodError = fieldErrors.method?.[0];

  return (
    <form onSubmit={onSubmit}>
      <VStack gap={4}>
        <Grid columns={{ minWidth: 200, max: 2 }} gap={4}>
          <FormField
            label="Amount in rupees"
            name="amount"
            type="number"
            step="0.01"
            min={0.01}
            required
            defaultValue={balanceCents / 100}
            error={fieldErrors.amount?.[0]}
          />
          <Selector
            label="Paid by"
            width="100%"
            value={method}
            onChange={(value) => setMethod(value as PaymentMethod)}
            options={Object.entries(PAYMENT_METHOD_WORDS).map(([value, label]) => ({
              value,
              label,
            }))}
            status={methodError ? { type: "error", message: methodError } : undefined}
          />
          <FormField
            label="Paid on"
            name="paidAt"
            type="datetime-local"
            hint="Leave empty to use the time now."
            error={fieldErrors.paidAt?.[0]}
          />
          <FormField
            label="Reference"
            name="reference"
            hint="UPI, bank or cheque number."
            error={fieldErrors.reference?.[0]}
          />
        </Grid>
        <TextAreaField label="Note" name="note" rows={2} error={fieldErrors.note?.[0]} />
        {error ? <Banner status="error" title={error} role="alert" /> : null}
        <HStack justify="end" gap={2}>
          <Button type="submit" label="Save payment" variant="primary" isLoading={pending} />
        </HStack>
      </VStack>
    </form>
  );
}
