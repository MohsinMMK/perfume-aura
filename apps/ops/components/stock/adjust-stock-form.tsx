"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import { formatQty } from "@/lib/money";
import { formNumber } from "@/lib/price-change";
import { adjustStockAction } from "@/lib/stock";

type Props = {
  variantId: string;
  /** On hand as this page last read it; the save is refused if it changed. */
  recordedQuantity: number;
  heldQuantity: number;
};

/** Sets the count of one size to what is really on the shelf. */
export function AdjustStockForm({ variantId, recordedQuantity, heldQuantity }: Props) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const fieldId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const idempotencyKeyRef = useRef<string | null>(null);

  function setSaving(saving: boolean) {
    setPending(saving);
    dialog?.setBusy(saving);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    idempotencyKeyRef.current ??= crypto.randomUUID();
    const payload = {
      idempotencyKey: idempotencyKeyRef.current,
      variantId,
      countedQuantity: formNumber(form.get("countedQuantity")),
      recordedQuantity,
      note: String(form.get("note") ?? "").trim(),
    };
    try {
      const result = await adjustStockAction(payload);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setSaving(false);
        // The count may have moved on: show the new one behind the message.
        router.refresh();
        return;
      }
      idempotencyKeyRef.current = null;
      showToast({ body: `Corrected. ${formatQty(result.data?.quantityAfter ?? 0)} on hand now.` });
      setSaving(false);
      dialog?.close();
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Try again: it will not be counted twice.");
      setSaving(false);
    }
  }

  const held =
    heldQuantity > 0 ? ` ${formatQty(heldQuantity)} held for website checkouts; count those too.` : "";

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <FormField
          label="Bottles there now"
          name="countedQuantity"
          id={`${fieldId}-countedQuantity`}
          type="number"
          required
          min={0}
          step={1}
          hint={`Ops says ${formatQty(recordedQuantity)}.${held}`}
          error={fieldErrors.countedQuantity?.[0]}
          inputClassName="min-h-11"
        />
        <TextAreaField
          label="Why it changed"
          name="note"
          id={`${fieldId}-note`}
          required
          rows={2}
          error={fieldErrors.note?.[0]}
        />
        {error ? <Banner status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            variant="primary"
            label="Save count"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
