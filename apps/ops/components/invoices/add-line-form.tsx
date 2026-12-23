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
import { addInvoiceLineAction } from "@/lib/invoices";
import { FormDialog, useFormDialog } from "@/components/astryx/form-dialog";
import { FormField } from "@/components/form-field";

type AddItemProps = {
  invoiceId: string;
  variants: { id: string; label: string; retailRupees: number }[];
};

export function AddInvoiceItem({
  isPrimary,
  ...props
}: AddItemProps & { isPrimary: boolean }) {
  return (
    <FormDialog
      label="Add item"
      title="Add item"
      variant={isPrimary ? "primary" : "secondary"}
    >
      <AddInvoiceLineForm {...props} />
    </FormDialog>
  );
}

function AddInvoiceLineForm({ invoiceId, variants }: AddItemProps) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useFormDialog();
  const [variantId, setVariantId] = useState("");
  const [unitPrice, setUnitPrice] = useState("0");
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
    let result: Awaited<ReturnType<typeof addInvoiceLineAction>>;
    try {
      result = await addInvoiceLineAction({
        invoiceId,
        variantId: variantId || undefined,
        description: String(fd.get("description") ?? "").trim(),
        quantity: Number(fd.get("quantity")),
        unitPrice: Number(fd.get("unitPrice")),
      });
    } catch {
      setError("We could not tell if the item was added. Close this and check the invoice first.");
      setPending(false);
      dialog?.setBusy(false);
      router.refresh();
      return;
    }
    if (!result.ok) {
      setError(result.error);
      setFieldErrors(result.fieldErrors ?? {});
      setPending(false);
      dialog?.setBusy(false);
      return;
    }
    showToast({ body: "Item added" });
    dialog?.close();
    router.refresh();
  }

  const variantError = fieldErrors.variantId?.[0];

  return (
    <form onSubmit={onSubmit}>
      <VStack gap={4}>
        <Selector
          label="Bottle"
          width="100%"
          hasSearch
          searchPlaceholder="Perfume name"
          presentation="adaptive"
          value={variantId}
          onChange={(value) => {
            setVariantId(value);
            const chosen = variants.find((variant) => variant.id === value);
            if (chosen) setUnitPrice(String(chosen.retailRupees));
          }}
          options={[
            { value: "", label: "Something else" },
            ...variants.map((variant) => ({ value: variant.id, label: variant.label })),
          ]}
          status={variantError ? { type: "error", message: variantError } : undefined}
        />
        <FormField
          label="What it is"
          name="description"
          required={!variantId}
          hint={
            variantId
              ? "Leave empty to use the perfume name and size."
              : "Only for things that are not a bottle, such as gift wrap."
          }
          error={fieldErrors.description?.[0]}
        />
        <Grid columns={{ minWidth: 200, max: 2 }} gap={4}>
          <FormField
            label="Quantity"
            name="quantity"
            type="number"
            required
            defaultValue="1"
            min={1}
            step={1}
            error={fieldErrors.quantity?.[0]}
          />
          <FormField
            label="Price each, in rupees"
            name="unitPrice"
            type="number"
            step="0.01"
            required
            value={unitPrice}
            onChange={setUnitPrice}
            min={0}
            hint={variantId ? "0 uses the normal price." : undefined}
            error={fieldErrors.unitPrice?.[0]}
          />
        </Grid>
        {error ? <Banner status="error" title={error} role="alert" /> : null}
        <HStack justify="end" gap={2}>
          <Button type="submit" label="Add item" variant="primary" isLoading={pending} />
        </HStack>
      </VStack>
    </form>
  );
}
