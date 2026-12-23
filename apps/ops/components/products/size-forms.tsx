"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack } from "@astryxdesign/core/HStack";
import { useToast } from "@astryxdesign/core/Toast";
import { useFormDialog } from "@/components/astryx/form-dialog";
import { FormField } from "@/components/form-field";
import type { ActionResult } from "@/lib/action-result";
import { describePriceChange, formNumber } from "@/lib/price-change";
import { createVariantAction, updateVariantAction, type VariantRow } from "@/lib/products";
import { suggestItemCode } from "@/lib/slug";

/** One size of a perfume, with the money only the owner sees. */
export type PricedSize = VariantRow & { costCents: number; retailCents: number };

/** Saves from a dialog: busy while it runs, then a toast, close and refresh. */
function useSizeSave() {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function save(action: () => Promise<ActionResult<unknown>>, done: string) {
    setPending(true);
    dialog?.setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await action();
      if (result.ok) {
        showToast({ body: done });
        dialog?.close();
        router.refresh();
      } else {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
      }
    } catch {
      setError("We could not tell if this was saved. Reload to check.");
    } finally {
      setPending(false);
      dialog?.setBusy(false);
    }
  }

  return { save, pending, error, fieldError: (name: string) => fieldErrors[name]?.[0] };
}

/** The whole record with some fields changed: the save replaces every field. */
function updateSize(
  size: PricedSize,
  changes: Partial<{
    sku: string;
    barcode: string;
    sizeMl: number;
    cost: number;
    retail: number;
    reorderLevel: number;
  }>,
) {
  return updateVariantAction({
    productId: size.productId,
    variantId: size.id,
    expectedVersion: size.version,
    sku: size.sku,
    barcode: size.barcode ?? "",
    sizeMl: size.sizeMl,
    cost: size.costCents / 100,
    retail: size.retailCents / 100,
    reorderLevel: size.reorderLevel,
    ...changes,
  });
}

function SaveRow({ label, pending, error }: { label: string; pending: boolean; error: string | null }) {
  return (
    <>
      {error ? <Banner role="alert" status="error" title={error} /> : null}
      <HStack justify="end">
        <Button
          type="submit"
          label={label}
          variant="primary"
          isLoading={pending}
          className="min-h-11"
        />
      </HStack>
    </>
  );
}

/** Asks first when the price really changes; `confirmChange` shows that step. */
export function SizePriceForm({
  size,
  confirmChange,
}: {
  size: PricedSize;
  confirmChange: (change: string, save: () => void) => void;
}) {
  const formId = useId();
  const dialog = useFormDialog();
  const { save, pending, error, fieldError } = useSizeSave();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const retail = formNumber(new FormData(event.currentTarget).get("retail"));
    const change = describePriceChange({
      sizeMl: size.sizeMl,
      fromPaise: size.retailCents,
      toRupees: retail,
    });
    const run = () => void save(() => updateSize(size, { retail }), "Price changed");
    if (change) confirmChange(change, run);
    // Not a number: let the save refuse it and say so.
    else if (Number.isNaN(retail)) run();
    else dialog?.close();
  }

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <FormField
          label="Price (₹)"
          name="retail"
          id={`${formId}-retail`}
          type="number"
          min={0}
          step="0.01"
          required
          defaultValue={size.retailCents / 100}
          error={fieldError("retail")}
          inputClassName="min-h-11"
        />
        <SaveRow label="Save price" pending={pending} error={error} />
      </FormLayout>
    </form>
  );
}

export function SizeEditForm({ size }: { size: PricedSize }) {
  const { save, pending, error, fieldError } = useSizeSave();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    void save(
      () =>
        updateSize(size, {
          sku: String(form.get("sku") ?? "").trim(),
          barcode: String(form.get("barcode") ?? "").trim(),
          sizeMl: formNumber(form.get("sizeMl")),
          cost: formNumber(form.get("cost")),
          reorderLevel: formNumber(form.get("reorderLevel")),
        }),
      "Saved",
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <SizeFields size={size} fieldError={fieldError} />
        <SaveRow label="Save changes" pending={pending} error={error} />
      </FormLayout>
    </form>
  );
}

export function AddSizeForm({
  productId,
  productName,
  isMadeWhenSold,
}: {
  productId: string;
  productName: string;
  /** Perfumes in a series are filled at the sale, so none need to be kept. */
  isMadeWhenSold: boolean;
}) {
  const formId = useId();
  const { save, pending, error, fieldError } = useSizeSave();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const sizeMl = formNumber(form.get("sizeMl"));
    void save(
      () =>
        createVariantAction({
          productId,
          sku: String(form.get("sku") ?? "").trim() || suggestItemCode(productName, sizeMl),
          barcode: String(form.get("barcode") ?? "").trim(),
          sizeMl,
          cost: formNumber(form.get("cost")),
          retail: formNumber(form.get("retail")),
          reorderLevel: formNumber(form.get("reorderLevel")),
        }),
      "Size added",
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <FormLayout>
        <SizeFields
          reorderLevel={isMadeWhenSold ? 0 : 2}
          fieldError={fieldError}
          price={
            <FormField
              label="Price (₹)"
              name="retail"
              id={`${formId}-retail`}
              type="number"
              min={0}
              step="0.01"
              required
              error={fieldError("retail")}
              inputClassName="min-h-11"
            />
          }
        />
        <SaveRow label="Add size" pending={pending} error={error} />
      </FormLayout>
    </form>
  );
}

function SizeFields({
  size,
  reorderLevel = size?.reorderLevel ?? 0,
  price,
  fieldError,
}: {
  size?: PricedSize;
  reorderLevel?: number;
  price?: React.ReactNode;
  fieldError: (name: string) => string | undefined;
}) {
  const id = useId();
  return (
    <>
      <FormField
        label="Size (ml)"
        name="sizeMl"
        id={`${id}-sizeMl`}
        type="number"
        min={1}
        step={1}
        required
        defaultValue={size?.sizeMl}
        error={fieldError("sizeMl")}
        inputClassName="min-h-11"
      />
      {price}
      <FormField
        label="Cost each (₹)"
        name="cost"
        id={`${id}-cost`}
        type="number"
        min={0}
        step="0.01"
        required
        hint="What one filled bottle costs you."
        defaultValue={size ? size.costCents / 100 : undefined}
        error={fieldError("cost")}
        inputClassName="min-h-11"
      />
      <FormField
        label="Reorder at"
        name="reorderLevel"
        id={`${id}-reorderLevel`}
        type="number"
        min={0}
        step={1}
        required
        hint="Ready bottles to keep. Use 0 if you fill them when they sell."
        defaultValue={reorderLevel}
        error={fieldError("reorderLevel")}
        inputClassName="min-h-11"
      />
      <FormField
        label="Item code"
        name="sku"
        id={`${id}-sku`}
        required={size !== undefined}
        hint={size ? undefined : "Leave empty and Ops makes one."}
        defaultValue={size?.sku}
        error={fieldError("sku")}
        inputClassName="min-h-11"
      />
      <FormField
        label="Barcode"
        name="barcode"
        id={`${id}-barcode`}
        defaultValue={size?.barcode ?? undefined}
        error={fieldError("barcode")}
        inputClassName="min-h-11"
      />
    </>
  );
}
