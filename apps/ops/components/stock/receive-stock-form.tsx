"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog, useSaveKeys } from "@/components/astryx/form-dialog";
import { FormField, TextAreaField } from "@/components/form-field";
import { formatQty } from "@/lib/money";
import { formNumber } from "@/lib/price-change";
import { fillBottlesAction, receiveStockAction } from "@/lib/stock";

/** Adds ready bottles of one size: filled here, or filled before they came. */
export function ReceiveStockForm({ variantId }: { variantId: string }) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const fieldId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const saveKeys = useSaveKeys();
  const [source, setSource] = useState("fill");
  const isFilledHere = source === "fill";
  // One key for both kinds: after a lost answer, switching must not add them twice.
  const saveName = `add:${variantId}`;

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
    const payload = {
      idempotencyKey: saveKeys.take(saveName),
      variantId,
      quantity: formNumber(form.get("quantity")),
      note: String(form.get("note") ?? "").trim(),
    };
    try {
      const result = isFilledHere
        ? await fillBottlesAction(payload)
        : await receiveStockAction(payload);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        setSaving(false);
        return;
      }
      saveKeys.done(saveName);
      showToast({ body: `Added. ${formatQty(result.data?.quantityAfter ?? 0)} on hand now.` });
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
        <SegmentedControl
          label="Where the bottles come from"
          value={source}
          onChange={(value) => {
            setSource(value);
            setError(null);
          }}
          isDisabled={pending}
          layout="fill"
          size="lg"
        >
          <SegmentedControlItem value="fill" label="Filled here" />
          <SegmentedControlItem value="ready" label="Already filled" />
        </SegmentedControl>
        <FormField
          label="Bottles to add"
          name="quantity"
          id={`${fieldId}-quantity`}
          type="number"
          required
          min={1}
          step={1}
          hint={
            isFilledHere
              ? "The oil, base, bottles and boxes they use come off your stock."
              : "Nothing else changes: oil and packaging are not taken off for these."
          }
          error={fieldErrors.quantity?.[0]}
          inputClassName="min-h-11"
        />
        <TextAreaField
          label="Note"
          name="note"
          id={`${fieldId}-note`}
          rows={2}
          error={fieldErrors.note?.[0]}
        />
        {error ? <Banner role="alert" status="error" title={error} /> : null}
        <HStack justify="end">
          <Button
            type="submit"
            variant="primary"
            label="Add bottles"
            isLoading={pending}
            className="min-h-11"
          />
        </HStack>
      </FormLayout>
    </form>
  );
}
