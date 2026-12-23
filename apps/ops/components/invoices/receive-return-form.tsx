"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { VStack } from "@astryxdesign/core/VStack";
import { FormDialog, useFormDialog } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import { receiveInvoiceReturnAction } from "@/lib/invoices";

type ReturnableLine = {
  id: string;
  description: string;
  quantityReturnable: number;
};

/** Holds the save key outside the form, so reopening after a lost answer is safe. */
export function ReceiveReturn({
  invoiceId,
  lines,
}: {
  invoiceId: string;
  lines: ReturnableLine[];
}) {
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  return (
    <FormDialog label="Take back bottles" title="Take back bottles">
      <ReceiveReturnForm
        invoiceId={invoiceId}
        lines={lines}
        idempotencyKey={idempotencyKey}
        onIdempotencyKeyChange={setIdempotencyKey}
      />
    </FormDialog>
  );
}

function ReceiveReturnForm({
  invoiceId,
  lines,
  idempotencyKey,
  onIdempotencyKeyChange,
}: {
  invoiceId: string;
  lines: ReturnableLine[];
  idempotencyKey: string | null;
  onIdempotencyKeyChange: (key: string | null) => void;
}) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [lineId, setLineId] = useState(lines.length === 1 ? (lines[0]?.id ?? "") : "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const key = idempotencyKey ?? crypto.randomUUID();
    onIdempotencyKeyChange(key);
    setPending(true);
    dialog?.setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await receiveInvoiceReturnAction({
        invoiceId,
        lineId: String(form.get("lineId") ?? ""),
        quantity: Number(form.get("quantity")),
        reason: String(form.get("reason") ?? ""),
        idempotencyKey: key,
      });
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setPending(false);
        dialog?.setBusy(false);
        return;
      }
      onIdempotencyKeyChange(null);
      showToast({
        body: `Bottles taken back. ${result.data?.quantityAfter ?? 0} on hand now.`,
      });
      formElement.reset();
      dialog?.close();
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Press Take back again; it will not be saved twice.");
      dialog?.setBusy(false);
    }
    setPending(false);
  }

  const lineError = fieldErrors.lineId?.[0];

  return (
    <form onSubmit={onSubmit}>
      <VStack gap={4}>
        <Text color="secondary">
          The bottles go back on your shelf. This does not give money back; do that yourself.
        </Text>
        <Selector
          label="Bottle"
          htmlName="lineId"
          isRequired
          width="100%"
          placeholder="Choose what came back"
          value={lineId}
          onChange={setLineId}
          options={lines.map((line) => ({
            value: line.id,
            label: `${line.description} · up to ${line.quantityReturnable}`,
          }))}
          status={lineError ? { type: "error", message: lineError } : undefined}
        />
        <FormField
          label="How many"
          name="quantity"
          type="number"
          min={1}
          step={1}
          required
          defaultValue={1}
          error={fieldErrors.quantity?.[0]}
        />
        <TextAreaField label="Why it came back" name="reason" required error={fieldErrors.reason?.[0]} />
        {error ? <Banner status="error" title={error} role="alert" /> : null}
        <HStack justify="end" gap={2}>
          <Button type="submit" label="Take back" variant="primary" isLoading={pending} />
        </HStack>
      </VStack>
    </form>
  );
}
