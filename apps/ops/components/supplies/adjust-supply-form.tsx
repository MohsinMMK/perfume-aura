"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import {
  exactSupplyQuantity,
  formatSupply,
  typedSupplyQuantity,
  type SupplyOption,
} from "@/components/supplies/supply-options";
import { formNumber } from "@/lib/price-change";
import { adjustSupplyAction } from "@/lib/production";

export type CountedSupply = SupplyOption & {
  /** On hand as this page last read it; the save is refused if it changed. */
  quantityOnHand: number;
  reservedQuantity: number;
};

/** Sets the count of one bottle, box or the base to what is really there. */
export function AdjustSupplyForm({ supply }: { supply: CountedSupply }) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const idempotencyKeyRef = useRef<string | null>(null);
  const { kind, quantityOnHand, reservedQuantity } = supply;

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
      supplyId: supply.id,
      countedQuantity: typedSupplyQuantity(kind, formNumber(form.get("countedQuantity"))),
      recordedQuantity: quantityOnHand,
      note: String(form.get("note") ?? "").trim(),
    };
    try {
      const result = await adjustSupplyAction(payload);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setSaving(false);
        // The count may have moved on: show the new one behind the message.
        router.refresh();
        return;
      }
      idempotencyKeyRef.current = null;
      showToast({
        body: `Corrected. ${formatSupply(kind, result.data?.quantityAfter ?? 0)} on hand now.`,
      });
      setSaving(false);
      dialog?.close();
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Try again: it will not be counted twice.");
      setSaving(false);
    }
  }

  const held =
    reservedQuantity > 0
      ? ` ${exactSupplyQuantity(kind, reservedQuantity)} held for website checkouts; count that too.`
      : "";

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <FormField
          label={kind === "base" ? "Litres there now" : "How many are there now"}
          name="countedQuantity"
          id="adjust-supply-count"
          type="number"
          min={0}
          step={kind === "base" ? 0.1 : 1}
          required
          hint={`Ops says ${exactSupplyQuantity(kind, quantityOnHand)}.${held}`}
          error={fieldErrors.countedQuantity?.[0]}
          inputClassName="min-h-11"
        />
        <TextAreaField
          label="Why it changed"
          name="note"
          id="adjust-supply-note"
          required
          rows={2}
          placeholder="Counted again, broken, spilled…"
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
