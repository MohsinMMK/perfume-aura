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
  formatSupply,
  typedSupplyQuantity,
  type SupplyOption,
} from "@/components/supplies/supply-options";
import { formNumber } from "@/lib/price-change";
import { receiveSupplyAction } from "@/lib/production";

type Props = {
  supply: SupplyOption;
  canViewCost: boolean;
};

/** Adds what was bought of one bottle, box or the base. */
export function ReceiveSupplyForm({ supply, canViewCost }: Props) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const idempotencyKeyRef = useRef<string | null>(null);
  const isBase = supply.kind === "base";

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
    const cost = String(form.get("totalCost") ?? "").trim();
    idempotencyKeyRef.current ??= crypto.randomUUID();
    const payload = {
      idempotencyKey: idempotencyKeyRef.current,
      supplyId: supply.id,
      quantity: typedSupplyQuantity(supply.kind, formNumber(form.get("quantity"))),
      supplierName: String(form.get("supplierName") ?? "").trim(),
      totalCost: cost === "" ? undefined : Number(cost),
      note: String(form.get("note") ?? "").trim(),
    };
    try {
      const result = await receiveSupplyAction(payload);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setSaving(false);
        return;
      }
      idempotencyKeyRef.current = null;
      showToast({
        body: `Added. ${formatSupply(supply.kind, result.data?.quantityAfter ?? 0)} on hand now.`,
      });
      setSaving(false);
      dialog?.close();
      router.refresh();
    } catch {
      setError("We could not tell if this was saved. Try again: it will not be added twice.");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <FormField
          label={isBase ? "Litres to add" : "How many to add"}
          name="quantity"
          id="receive-supply-quantity"
          type="number"
          min={isBase ? 0.001 : 1}
          step={isBase ? 0.5 : 1}
          required
          error={fieldErrors.quantity?.[0]}
          inputClassName="min-h-11"
        />
        {canViewCost ? (
          <FormField
            label="Total paid (₹)"
            name="totalCost"
            id="receive-supply-cost"
            type="number"
            min={0}
            step="0.01"
            error={fieldErrors.totalCost?.[0]}
            inputClassName="min-h-11"
          />
        ) : null}
        <FormField
          label="Supplier"
          name="supplierName"
          id="receive-supply-supplier"
          error={fieldErrors.supplierName?.[0]}
          inputClassName="min-h-11"
        />
        <TextAreaField
          label="Note"
          name="note"
          id="receive-supply-note"
          rows={2}
          error={fieldErrors.note?.[0]}
        />
        {error ? <Banner status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            variant="primary"
            label="Add"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
